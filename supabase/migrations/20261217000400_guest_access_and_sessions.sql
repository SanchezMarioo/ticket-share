-- ============================================================================
-- TicketShare — Migration 012 (Fase 11): Public Room Entry & Guest Sessions
-- Implements:
--   1. `public.resolve_room_entry_public` (anon/authenticated safe pre-auth check,
--      never leaks `room_id`, `name`, `pin_hash`, or private room metadata).
--   2. `public.join_room_as_guest` (transactional guest identity + opaque
--      session + room membership creation for `registration_requirement = 'opcional'`).
--   3. Server-only guest session context, room detail, confirmation, leave,
--      and session revocation RPCs backed by `guest_identities` + `guest_sessions`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Public Room Entry Pre-Resolution (No room_id or PII exposed)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resolve_room_entry_public(
  p_room_code TEXT DEFAULT NULL,
  p_invitation_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code TEXT;
  v_token TEXT;
  v_token_hash TEXT;
  v_room RECORD;
  v_inv RECORD;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  v_code := NULLIF(upper(trim(COALESCE(p_room_code, ''))), '');
  v_token := NULLIF(trim(COALESCE(p_invitation_token, '')), '');

  IF (v_code IS NULL AND v_token IS NULL) OR (v_code IS NOT NULL AND v_token IS NOT NULL) THEN
    RAISE EXCEPTION 'Provide either room_code or invitation_token'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_code IS NOT NULL THEN
    IF v_code !~ '^[A-Z0-9-]{6,16}$' THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
    END IF;

    SELECT r.id, r.access_mode, r.registration_requirement, r.is_discoverable, r.status
      INTO v_room
      FROM public.rooms r
     WHERE r.room_code = v_code
     LIMIT 1;

    IF v_room.id IS NULL OR v_room.access_mode = 'solo_invitacion' OR v_room.is_discoverable IS NOT TRUE THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
    END IF;

    RETURN jsonb_build_object(
      'resolved', true,
      'access_mode', v_room.access_mode,
      'registration_requirement', v_room.registration_requirement,
      'requires_pin', (v_room.access_mode = 'por_codigo'),
      'is_immutable', (v_room.status IN ('bloqueada', 'finalizada'))
    );
  END IF;

  IF char_length(v_token) < 16 OR char_length(v_token) > 256 THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
  END IF;

  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  SELECT
    ri.id,
    ri.max_uses,
    ri.uses_count,
    ri.expires_at,
    ri.revoked_at,
    r.access_mode,
    r.registration_requirement,
    r.status AS room_status
    INTO v_inv
    FROM public.room_invitations ri
    JOIN public.rooms r
      ON r.id = ri.room_id
   WHERE ri.token_hash = v_token_hash
   LIMIT 1;

  IF v_inv.id IS NULL THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'invitation_revoked');
  END IF;

  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= v_now THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'invitation_expired');
  END IF;

  IF v_inv.max_uses IS NOT NULL AND v_inv.uses_count >= v_inv.max_uses THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'invitation_exhausted');
  END IF;

  RETURN jsonb_build_object(
    'resolved', true,
    'access_mode', v_inv.access_mode,
    'registration_requirement', v_inv.registration_requirement,
    'requires_pin', (v_inv.access_mode = 'por_codigo'),
    'is_immutable', (v_inv.room_status IN ('bloqueada', 'finalizada'))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_room_entry_public(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_room_entry_public(TEXT, TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Private Active Guest Session Verification Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.verify_guest_session(p_session_token_hash TEXT)
RETURNS TABLE (
  session_id UUID,
  guest_identity_id UUID,
  display_name TEXT,
  short_name TEXT,
  avatar_color public.participant_color_token,
  expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_row RECORD;
BEGIN
  IF p_session_token_hash IS NULL OR p_session_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN;
  END IF;

  SELECT
    gs.id AS session_id,
    gi.id AS guest_identity_id,
    gi.display_name,
    gi.short_name,
    gi.avatar_color,
    gs.expires_at
    INTO v_row
    FROM public.guest_sessions gs
    JOIN public.guest_identities gi
      ON gi.id = gs.guest_identity_id
   WHERE gs.session_token_hash = p_session_token_hash
     AND gs.revoked_at IS NULL
     AND gs.expires_at > v_now
     AND gi.converted_to_user_id IS NULL
   LIMIT 1;

  IF v_row.session_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.guest_sessions
     SET last_used_at = v_now
   WHERE id = v_row.session_id;

  UPDATE public.guest_identities
     SET last_seen_at = v_now
   WHERE id = v_row.guest_identity_id;

  session_id := v_row.session_id;
  guest_identity_id := v_row.guest_identity_id;
  display_name := v_row.display_name;
  short_name := v_row.short_name;
  avatar_color := v_row.avatar_color;
  expires_at := v_row.expires_at;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION private.verify_guest_session(TEXT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Transactional Guest Join RPC (Server-Only / service_role)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.join_room_as_guest(
  p_room_code TEXT DEFAULT NULL,
  p_invitation_token TEXT DEFAULT NULL,
  p_pin_secret TEXT DEFAULT NULL,
  p_display_name TEXT DEFAULT NULL,
  p_short_name TEXT DEFAULT NULL,
  p_avatar_color public.participant_color_token DEFAULT 'teal',
  p_ticket_scope public.ticket_participation_scope DEFAULT 'all_existing_and_future',
  p_new_session_token_hash TEXT DEFAULT NULL,
  p_session_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_existing_session_token_hash TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code TEXT;
  v_token TEXT;
  v_token_hash TEXT;
  v_display_name TEXT;
  v_short_name TEXT;
  v_room RECORD;
  v_inv_id UUID;
  v_inv_room_id UUID;
  v_inv_revoked_at TIMESTAMPTZ;
  v_inv_expires_at TIMESTAMPTZ;
  v_inv_max_uses INTEGER;
  v_inv_uses_count INTEGER;
  v_secret RECORD;
  v_guest_id UUID;
  v_reused_session BOOLEAN := false;
  v_existing_rp_id UUID;
  v_existing_rp_status public.participant_status;
  v_participant_id UUID;
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_next_attempts INTEGER;
  v_locked_until TIMESTAMPTZ;
BEGIN
  v_code := NULLIF(upper(trim(COALESCE(p_room_code, ''))), '');
  v_token := NULLIF(trim(COALESCE(p_invitation_token, '')), '');

  IF (v_code IS NULL AND v_token IS NULL) OR (v_code IS NOT NULL AND v_token IS NOT NULL) THEN
    RAISE EXCEPTION 'Provide either room_code or invitation_token'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_new_session_token_hash IS NULL OR p_new_session_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid guest session token hash'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_session_expires_at IS NULL OR p_session_expires_at <= v_now THEN
    RAISE EXCEPTION 'Invalid guest session expiration'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Check optional existing active guest session first
  IF p_existing_session_token_hash IS NOT NULL AND p_existing_session_token_hash ~ '^[0-9a-f]{64}$' THEN
    SELECT v.guest_identity_id
      INTO v_guest_id
      FROM private.verify_guest_session(p_existing_session_token_hash) v
     LIMIT 1;
    IF v_guest_id IS NOT NULL THEN
      v_reused_session := true;
    END IF;
  END IF;

  v_display_name := trim(COALESCE(p_display_name, ''));
  v_short_name := trim(COALESCE(p_short_name, ''));

  IF v_guest_id IS NULL THEN
    IF char_length(v_display_name) < 1 OR char_length(v_display_name) > 80 THEN
      RAISE EXCEPTION 'Guest display name must be between 1 and 80 characters'
        USING ERRCODE = 'check_violation';
    END IF;
    IF char_length(v_short_name) < 1 OR char_length(v_short_name) > 24 THEN
      RAISE EXCEPTION 'Guest short name must be between 1 and 24 characters'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    SELECT gi.display_name, gi.short_name, gi.avatar_color
      INTO v_display_name, v_short_name, p_avatar_color
      FROM public.guest_identities gi
     WHERE gi.id = v_guest_id;
  END IF;

  -- Resolve target room securely
  IF v_code IS NOT NULL THEN
    IF v_code !~ '^[A-Z0-9-]{6,16}$' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'not_available');
    END IF;

    SELECT r.*
      INTO v_room
      FROM public.rooms r
     WHERE r.room_code = v_code
       FOR SHARE;

    IF v_room.id IS NULL OR v_room.access_mode = 'solo_invitacion' OR v_room.is_discoverable IS NOT TRUE THEN
      RETURN jsonb_build_object('ok', false, 'error', 'not_available');
    END IF;
  ELSE
    IF char_length(v_token) < 16 OR char_length(v_token) > 256 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'not_available');
    END IF;

    v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');
    SELECT ri.id, ri.room_id, ri.revoked_at, ri.expires_at, ri.max_uses, ri.uses_count
      INTO v_inv_id, v_inv_room_id, v_inv_revoked_at, v_inv_expires_at, v_inv_max_uses, v_inv_uses_count
      FROM public.room_invitations ri
     WHERE ri.token_hash = v_token_hash
       FOR UPDATE;

    IF v_inv_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'not_available');
    END IF;
    IF v_inv_revoked_at IS NOT NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invitation_revoked');
    END IF;
    IF v_inv_expires_at IS NOT NULL AND v_inv_expires_at <= v_now THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invitation_expired');
    END IF;

    SELECT r.*
      INTO v_room
      FROM public.rooms r
     WHERE r.id = v_inv_room_id
       FOR SHARE;
  END IF;

  IF v_room.registration_requirement = 'obligatorio' THEN
    RAISE EXCEPTION 'This room requires a registered account'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_room.status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Cannot join an immutable room in status %', v_room.status
      USING ERRCODE = 'check_violation';
  END IF;

  -- Check existing participation if guest identity already exists
  IF v_guest_id IS NOT NULL THEN
    SELECT rp.id, rp.status
      INTO v_existing_rp_id, v_existing_rp_status
      FROM public.room_participants rp
     WHERE rp.room_id = v_room.id
       AND rp.guest_identity_id = v_guest_id
       FOR UPDATE;

    IF v_existing_rp_id IS NOT NULL THEN
      IF v_existing_rp_status = 'removed' THEN
        RAISE EXCEPTION 'Participant was removed from this room'
          USING ERRCODE = 'insufficient_privilege';
      END IF;

      IF v_existing_rp_status = 'active' THEN
        RETURN jsonb_build_object(
          'ok', true,
          'room_id', v_room.id,
          'guest_identity_id', v_guest_id,
          'participant_id', v_existing_rp_id,
          'already_member', true,
          'reused_session', true
        );
      END IF;
    END IF;
  END IF;

  IF v_inv_id IS NOT NULL AND v_inv_max_uses IS NOT NULL AND v_inv_uses_count >= v_inv_max_uses THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_exhausted');
  END IF;

  -- Validate PIN if room requires it
  IF v_room.access_mode = 'por_codigo' THEN
    SELECT *
      INTO v_secret
      FROM public.room_access_secrets ras
     WHERE ras.room_id = v_room.id
       FOR UPDATE;

    IF v_secret.room_id IS NULL THEN
      RAISE EXCEPTION 'Room PIN configuration missing'
        USING ERRCODE = 'internal_error';
    END IF;

    IF v_secret.pin_locked_until IS NOT NULL AND v_secret.pin_locked_until > v_now THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', 'pin_locked',
        'locked_until', v_secret.pin_locked_until,
        'failed_attempts', v_secret.failed_pin_attempts
      );
    END IF;

    IF p_pin_secret IS NULL OR trim(p_pin_secret) = '' OR extensions.crypt(p_pin_secret, v_secret.pin_hash) <> v_secret.pin_hash THEN
      v_next_attempts := v_secret.failed_pin_attempts + 1;
      v_locked_until := CASE
        WHEN v_next_attempts >= 5 THEN v_now + interval '15 minutes'
        ELSE NULL
      END;

      UPDATE public.room_access_secrets
         SET failed_pin_attempts = v_next_attempts,
             pin_locked_until = v_locked_until
       WHERE room_id = v_room.id;

      IF v_locked_until IS NOT NULL THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'pin_locked',
          'locked_until', v_locked_until,
          'failed_attempts', v_next_attempts
        );
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'error', 'invalid_pin',
        'failed_attempts', v_next_attempts
      );
    END IF;

    IF v_secret.failed_pin_attempts > 0 OR v_secret.pin_locked_until IS NOT NULL THEN
      UPDATE public.room_access_secrets
         SET failed_pin_attempts = 0,
             pin_locked_until = NULL
       WHERE room_id = v_room.id;
    END IF;
  END IF;

  -- Create guest identity + opaque session only after all room/PIN/invitation checks pass
  IF v_guest_id IS NULL THEN
    INSERT INTO public.guest_identities (
      display_name,
      short_name,
      avatar_color
    )
    VALUES (
      v_display_name,
      v_short_name,
      p_avatar_color
    )
    RETURNING id INTO v_guest_id;

    INSERT INTO public.guest_sessions (
      guest_identity_id,
      session_token_hash,
      expires_at
    )
    VALUES (
      v_guest_id,
      p_new_session_token_hash,
      p_session_expires_at
    );
  END IF;

  IF v_existing_rp_id IS NOT NULL AND v_existing_rp_status = 'left' THEN
    UPDATE public.room_participants
       SET status = 'active',
           left_at = NULL,
           left_handling_strategy = NULL,
           ticket_participation_scope = p_ticket_scope,
           display_name = v_display_name,
           short_name = v_short_name,
           color_token = p_avatar_color,
           joined_at = v_now
     WHERE id = v_existing_rp_id
     RETURNING id INTO v_participant_id;
  ELSE
    INSERT INTO public.room_participants (
      room_id,
      participant_kind,
      guest_identity_id,
      role,
      status,
      display_name,
      short_name,
      color_token,
      ticket_participation_scope
    )
    VALUES (
      v_room.id,
      'guest',
      v_guest_id,
      'participant',
      'active',
      v_display_name,
      v_short_name,
      p_avatar_color,
      p_ticket_scope
    )
    RETURNING id INTO v_participant_id;
  END IF;

  IF v_inv_id IS NOT NULL THEN
    UPDATE public.room_invitations
       SET uses_count = uses_count + 1
     WHERE id = v_inv_id;
  END IF;

  INSERT INTO public.room_events (
    room_id,
    actor_participant_id,
    actor_type,
    event_type,
    entity_type,
    entity_id,
    payload
  )
  VALUES (
    v_room.id,
    v_participant_id,
    'guest',
    'participant_joined',
    'room_participant',
    v_participant_id,
    jsonb_build_object('participant_kind', 'guest')
  );

  UPDATE public.rooms
     SET last_activity_at = v_now,
         updated_at = v_now
   WHERE id = v_room.id;

  RETURN jsonb_build_object(
    'ok', true,
    'room_id', v_room.id,
    'guest_identity_id', v_guest_id,
    'participant_id', v_participant_id,
    'already_member', false,
    'reused_session', v_reused_session
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_room_as_guest(
  TEXT,
  TEXT,
  TEXT,
  TEXT,
  TEXT,
  public.participant_color_token,
  public.ticket_participation_scope,
  TEXT,
  TIMESTAMPTZ,
  TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_room_as_guest(
  TEXT,
  TEXT,
  TEXT,
  TEXT,
  TEXT,
  public.participant_color_token,
  public.ticket_participation_scope,
  TEXT,
  TIMESTAMPTZ,
  TEXT
) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Server-Only Guest Session & Room Operations (Verified by Cookie Hash)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_guest_session_context(p_session_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session RECORD;
BEGIN
  SELECT *
    INTO v_session
    FROM private.verify_guest_session(p_session_token_hash)
   LIMIT 1;

  IF v_session.session_id IS NULL THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'session_id', v_session.session_id,
    'guest_identity_id', v_session.guest_identity_id,
    'display_name', v_session.display_name,
    'short_name', v_session.short_name,
    'avatar_color', v_session.avatar_color,
    'expires_at', v_session.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_session_context(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_guest_session_context(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.get_guest_room_detail(
  p_session_token_hash TEXT,
  p_room_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session RECORD;
  v_room RECORD;
  v_participants JSONB;
  v_events JSONB;
BEGIN
  SELECT *
    INTO v_session
    FROM private.verify_guest_session(p_session_token_hash)
   LIMIT 1;

  IF v_session.session_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Strictly verify active membership in this exact room
  IF NOT EXISTS (
    SELECT 1
      FROM public.room_participants rp
     WHERE rp.room_id = p_room_id
       AND rp.guest_identity_id = v_session.guest_identity_id
       AND rp.participant_kind = 'guest'
       AND rp.status = 'active'
  ) THEN
    RETURN NULL;
  END IF;

  SELECT
    r.id,
    r.host_user_id,
    r.room_code,
    r.name,
    r.description,
    r.status,
    r.currency,
    r.access_mode,
    r.registration_requirement,
    r.is_discoverable,
    r.created_at,
    r.updated_at,
    r.last_activity_at,
    r.locked_at,
    r.finished_at
    INTO v_room
    FROM public.rooms r
   WHERE r.id = p_room_id;

  IF v_room.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', rp.id,
        'room_id', rp.room_id,
        'participant_kind', rp.participant_kind,
        'user_id', rp.user_id,
        'guest_identity_id', rp.guest_identity_id,
        'role', rp.role,
        'status', rp.status,
        'display_name', rp.display_name,
        'short_name', rp.short_name,
        'color_token', rp.color_token,
        'avatar_url', rp.avatar_url,
        'ticket_participation_scope', rp.ticket_participation_scope,
        'confirmation_status', rp.confirmation_status,
        'confirmed_at', rp.confirmed_at,
        'left_handling_strategy', rp.left_handling_strategy,
        'joined_at', rp.joined_at,
        'left_at', rp.left_at
      )
      ORDER BY rp.joined_at ASC
    ),
    '[]'::jsonb
  )
    INTO v_participants
    FROM public.room_participants rp
   WHERE rp.room_id = p_room_id;

  SELECT COALESCE(
    jsonb_agg(ev ORDER BY ev.created_at DESC),
    '[]'::jsonb
  )
    INTO v_events
    FROM (
      SELECT
        re.id,
        re.room_id,
        re.actor_participant_id,
        re.actor_type,
        re.event_type,
        re.entity_type,
        re.entity_id,
        re.payload,
        re.created_at
        FROM public.room_events re
       WHERE re.room_id = p_room_id
       ORDER BY re.created_at DESC
       LIMIT 20
    ) ev;

  RETURN jsonb_build_object(
    'guest_identity_id', v_session.guest_identity_id,
    'room', to_jsonb(v_room),
    'participants', v_participants,
    'events', v_events
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_room_detail(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_guest_room_detail(TEXT, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.update_guest_own_confirmation(
  p_session_token_hash TEXT,
  p_room_id UUID,
  p_confirmation_status public.confirmation_status
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session RECORD;
  v_room_status public.room_status;
  v_rp_id UUID;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  SELECT *
    INTO v_session
    FROM private.verify_guest_session(p_session_token_hash)
   LIMIT 1;

  IF v_session.session_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired guest session'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.status INTO v_room_status FROM public.rooms r WHERE r.id = p_room_id FOR SHARE;
  IF v_room_status IS NULL OR v_room_status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Room is immutable or not found'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.room_participants
     SET confirmation_status = p_confirmation_status,
         confirmed_at = CASE WHEN p_confirmation_status = 'confirmed' THEN v_now ELSE NULL END
   WHERE room_id = p_room_id
     AND guest_identity_id = v_session.guest_identity_id
     AND participant_kind = 'guest'
     AND status = 'active'
   RETURNING id INTO v_rp_id;

  IF v_rp_id IS NULL THEN
    RAISE EXCEPTION 'Guest is not an active member of this room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.update_guest_own_confirmation(TEXT, UUID, public.confirmation_status)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_guest_own_confirmation(TEXT, UUID, public.confirmation_status)
  TO service_role;

CREATE OR REPLACE FUNCTION public.leave_room_as_guest(
  p_session_token_hash TEXT,
  p_room_id UUID,
  p_strategy public.left_handling_strategy
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session RECORD;
  v_room_status public.room_status;
  v_rp RECORD;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  SELECT *
    INTO v_session
    FROM private.verify_guest_session(p_session_token_hash)
   LIMIT 1;

  IF v_session.session_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired guest session'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.status INTO v_room_status FROM public.rooms r WHERE r.id = p_room_id FOR SHARE;
  IF v_room_status IS NULL OR v_room_status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Room is immutable or not found'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT *
    INTO v_rp
    FROM public.room_participants rp
   WHERE rp.room_id = p_room_id
     AND rp.guest_identity_id = v_session.guest_identity_id
     AND rp.participant_kind = 'guest'
     FOR UPDATE;

  IF v_rp.id IS NULL OR v_rp.status <> 'active' THEN
    RAISE EXCEPTION 'Guest is not an active member of this room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_strategy = 'release_consumptions' THEN
    DELETE FROM public.item_consumptions ic
     WHERE ic.room_id = p_room_id
       AND ic.participant_id = v_rp.id;
  END IF;

  UPDATE public.room_participants
     SET status = 'left',
         left_at = v_now,
         left_handling_strategy = p_strategy
   WHERE id = v_rp.id;

  INSERT INTO public.room_events (
    room_id,
    actor_participant_id,
    actor_type,
    event_type,
    entity_type,
    entity_id,
    payload
  )
  VALUES (
    p_room_id,
    v_rp.id,
    'guest',
    'participant_left',
    'room_participant',
    v_rp.id,
    jsonb_build_object('strategy', p_strategy)
  );

  UPDATE public.rooms
     SET last_activity_at = v_now,
         updated_at = v_now
   WHERE id = p_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.leave_room_as_guest(TEXT, UUID, public.left_handling_strategy)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leave_room_as_guest(TEXT, UUID, public.left_handling_strategy)
  TO service_role;

CREATE OR REPLACE FUNCTION public.revoke_guest_session(p_session_token_hash TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_revoked_id UUID;
BEGIN
  IF p_session_token_hash IS NULL OR p_session_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  UPDATE public.guest_sessions
     SET revoked_at = pg_catalog.now()
   WHERE session_token_hash = p_session_token_hash
     AND revoked_at IS NULL
   RETURNING id INTO v_revoked_id;

  RETURN v_revoked_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_guest_session(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_guest_session(TEXT) TO service_role;
