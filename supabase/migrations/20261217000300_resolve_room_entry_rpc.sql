-- ============================================================================
-- TicketShare — Migration 011 (Fase 10): Safe Room Entry Resolution RPC
-- Resolves room entry by short `room_code` (discoverable rooms) or secret
-- `invitation_token` (active invitations) without exposing private room fields
-- or permitting enumeration of private / non-discoverable rooms.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.resolve_room_entry(
  p_room_code TEXT DEFAULT NULL,
  p_invitation_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_guest_id UUID;
  v_code TEXT;
  v_token TEXT;
  v_token_hash TEXT;
  v_room RECORD;
  v_inv RECORD;
  v_existing_status public.participant_status;
  v_already_member BOOLEAN := false;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  v_user_id := private.current_app_user_id();
  IF v_user_id IS NULL THEN
    v_guest_id := private.current_guest_identity_id();
  END IF;

  IF v_user_id IS NULL AND v_guest_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to resolve room entry'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_code := NULLIF(upper(trim(COALESCE(p_room_code, ''))), '');
  v_token := NULLIF(trim(COALESCE(p_invitation_token, '')), '');

  IF (v_code IS NULL AND v_token IS NULL) OR (v_code IS NOT NULL AND v_token IS NOT NULL) THEN
    RAISE EXCEPTION 'Provide either room_code or invitation_token'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Branch 1: Lookup by room_code (only active members or discoverable rooms)
  IF v_code IS NOT NULL THEN
    IF v_code !~ '^[A-Z0-9-]{6,16}$' THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
    END IF;

    SELECT r.id, r.access_mode, r.registration_requirement, r.is_discoverable, r.status
      INTO v_room
      FROM public.rooms r
     WHERE r.room_code = v_code
     LIMIT 1;

    IF v_room.id IS NULL THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
    END IF;

    v_existing_status := NULL;
    IF v_user_id IS NOT NULL THEN
      SELECT rp.status
        INTO v_existing_status
        FROM public.room_participants rp
       WHERE rp.room_id = v_room.id
         AND rp.user_id = v_user_id
       LIMIT 1;
    ELSE
      SELECT rp.status
        INTO v_existing_status
        FROM public.room_participants rp
       WHERE rp.room_id = v_room.id
         AND rp.guest_identity_id = v_guest_id
       LIMIT 1;
    END IF;

    v_already_member := (v_existing_status IS NOT DISTINCT FROM 'active');

    -- Active members already have RLS access; otherwise block invite-only or non-discoverable codes uniformly
    IF NOT v_already_member THEN
      IF v_room.access_mode = 'solo_invitacion' OR v_room.is_discoverable IS NOT TRUE THEN
        RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'resolved', true,
      'room_id', v_room.id,
      'access_mode', v_room.access_mode,
      'registration_requirement', v_room.registration_requirement,
      'requires_pin', (NOT v_already_member AND v_room.access_mode = 'por_codigo'),
      'already_member', v_already_member,
      'is_immutable', (v_room.status IN ('bloqueada', 'finalizada'))
    );
  END IF;

  -- Branch 2: Lookup by invitation_token (SHA-256 hex digest matching attempt_join_room)
  IF char_length(v_token) < 16 OR char_length(v_token) > 256 THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
  END IF;

  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  SELECT
    ri.id,
    ri.room_id,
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
     FOR SHARE OF ri;

  IF v_inv.id IS NULL THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'not_available');
  END IF;

  v_existing_status := NULL;
  IF v_user_id IS NOT NULL THEN
    SELECT rp.status
      INTO v_existing_status
      FROM public.room_participants rp
     WHERE rp.room_id = v_inv.room_id
       AND rp.user_id = v_user_id
     LIMIT 1;
  ELSE
    SELECT rp.status
      INTO v_existing_status
      FROM public.room_participants rp
     WHERE rp.room_id = v_inv.room_id
       AND rp.guest_identity_id = v_guest_id
     LIMIT 1;
  END IF;

  v_already_member := (v_existing_status IS NOT DISTINCT FROM 'active');

  IF NOT v_already_member THEN
    IF v_inv.revoked_at IS NOT NULL THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'invitation_revoked');
    END IF;

    IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= v_now THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'invitation_expired');
    END IF;

    IF v_inv.max_uses IS NOT NULL AND v_inv.uses_count >= v_inv.max_uses THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'invitation_exhausted');
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'resolved', true,
    'room_id', v_inv.room_id,
    'access_mode', v_inv.access_mode,
    'registration_requirement', v_inv.registration_requirement,
    'requires_pin', (NOT v_already_member AND v_inv.access_mode = 'por_codigo'),
    'already_member', v_already_member,
    'is_immutable', (v_inv.room_status IN ('bloqueada', 'finalizada'))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_room_entry(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_room_entry(TEXT, TEXT) TO authenticated;
