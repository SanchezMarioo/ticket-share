-- ============================================================================
-- TicketShare — Migration 005: Transactional RPCs & Deterministic Hamilton Math
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Sections 4, 5.2, 5.3, 6.2)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Internal Deterministic Hamilton (Largest Remainder) Allocator
-- Tie-breaker: (remainder DESC, weight DESC, participant_id ASC)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.allocate_cents_hamilton(
  p_total_cents BIGINT,
  p_weights NUMERIC[],
  p_ids UUID[]
)
RETURNS TABLE (participant_id UUID, allocated_cents BIGINT, base_cents BIGINT, adjustment_cents INTEGER)
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_len INTEGER;
  v_total_weight NUMERIC := 0;
  v_i INTEGER;
  v_sum_base BIGINT := 0;
  v_rem BIGINT;
  v_bases BIGINT[];
  v_rems NUMERIC[];
  v_adjs INTEGER[];
  v_idx INTEGER;
BEGIN
  v_len := COALESCE(array_length(p_ids, 1), 0);
  IF v_len = 0 THEN
    RETURN;
  END IF;

  IF p_total_cents <= 0 THEN
    FOR v_i IN 1..v_len LOOP
      participant_id := p_ids[v_i];
      allocated_cents := 0;
      base_cents := 0;
      adjustment_cents := 0;
      RETURN NEXT;
    END LOOP;
    RETURN;
  END IF;

  FOR v_i IN 1..v_len LOOP
    v_total_weight := v_total_weight + GREATEST(0, COALESCE(p_weights[v_i], 0));
  END LOOP;

  IF v_total_weight <= 0 THEN
    FOR v_i IN 1..v_len LOOP
      participant_id := p_ids[v_i];
      allocated_cents := 0;
      base_cents := 0;
      adjustment_cents := 0;
      RETURN NEXT;
    END LOOP;
    RETURN;
  END IF;

  v_bases := array_fill(0::bigint, ARRAY[v_len]);
  v_rems := array_fill(0::numeric, ARRAY[v_len]);
  v_adjs := array_fill(0::integer, ARRAY[v_len]);

  FOR v_i IN 1..v_len LOOP
    DECLARE
      v_w NUMERIC := GREATEST(0, COALESCE(p_weights[v_i], 0));
      v_exact NUMERIC;
      v_floor BIGINT;
    BEGIN
      v_exact := (p_total_cents::numeric * v_w) / v_total_weight;
      v_floor := floor(v_exact)::bigint;
      v_bases[v_i] := v_floor;
      v_rems[v_i] := (p_total_cents::numeric * v_w) - (v_floor::numeric * v_total_weight);
      v_sum_base := v_sum_base + v_floor;
    END;
  END LOOP;

  v_rem := p_total_cents - v_sum_base;

  IF v_rem > 0 THEN
    FOR v_idx IN
      SELECT s.i
        FROM generate_series(1, v_len) AS s(i)
       WHERE GREATEST(0, COALESCE(p_weights[s.i], 0)) > 0
       ORDER BY v_rems[s.i] DESC, COALESCE(p_weights[s.i], 0) DESC, p_ids[s.i]::text ASC
       LIMIT v_rem
    LOOP
      v_adjs[v_idx] := 1;
    END LOOP;
  END IF;

  FOR v_i IN 1..v_len LOOP
    participant_id := p_ids[v_i];
    base_cents := v_bases[v_i];
    adjustment_cents := v_adjs[v_i];
    allocated_cents := v_bases[v_i] + v_adjs[v_i];
    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.allocate_cents_hamilton(BIGINT, NUMERIC[], UUID[]) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Create Room (Registered Clerk Users Only — Decision 3.6)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_room(
  p_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_currency CHAR(3) DEFAULT 'EUR',
  p_access_mode public.room_access_mode DEFAULT 'abierta',
  p_registration_requirement public.room_registration_requirement DEFAULT 'opcional',
  p_is_discoverable BOOLEAN DEFAULT false,
  p_room_code TEXT DEFAULT NULL,
  p_pin_secret TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_user_rec RECORD;
  v_room_id UUID;
  v_host_participant_id UUID;
  v_room_code TEXT;
  v_attempts INTEGER := 0;
BEGIN
  v_user_id := private.current_app_user_id();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Only registered authenticated users can create rooms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT u.id, u.display_name, u.short_name, u.avatar_url, u.default_color
    INTO v_user_rec
    FROM public.users u
   WHERE u.id = v_user_id
     AND u.deleted_at IS NULL;

  IF v_user_rec.id IS NULL THEN
    RAISE EXCEPTION 'User profile not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF p_access_mode = 'por_codigo' AND (p_pin_secret IS NULL OR char_length(trim(p_pin_secret)) < 4) THEN
    RAISE EXCEPTION 'PIN secret (min 4 chars) is required for por_codigo rooms'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_room_code IS NOT NULL THEN
    v_room_code := upper(trim(p_room_code));
  ELSE
    LOOP
      v_attempts := v_attempts + 1;
      v_room_code := upper(substring(replace(gen_random_uuid()::text, '-', '') FROM 1 FOR 8));
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.rooms r WHERE r.room_code = v_room_code);
      IF v_attempts >= 10 THEN
        RAISE EXCEPTION 'Could not generate unique room_code';
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.rooms (
    host_user_id,
    room_code,
    name,
    description,
    currency,
    access_mode,
    registration_requirement,
    is_discoverable
  )
  VALUES (
    v_user_id,
    v_room_code,
    trim(p_name),
    p_description,
    upper(p_currency),
    p_access_mode,
    p_registration_requirement,
    CASE WHEN p_access_mode = 'solo_invitacion' THEN false ELSE p_is_discoverable END
  )
  RETURNING id INTO v_room_id;

  IF p_access_mode = 'por_codigo' THEN
    INSERT INTO public.room_access_secrets (room_id, pin_hash)
    VALUES (v_room_id, extensions.crypt(p_pin_secret, extensions.gen_salt('bf', 10)));
  END IF;

  INSERT INTO public.room_participants (
    room_id,
    participant_kind,
    user_id,
    role,
    status,
    display_name,
    short_name,
    color_token,
    avatar_url,
    ticket_participation_scope
  )
  VALUES (
    v_room_id,
    'registered',
    v_user_id,
    'host',
    'active',
    v_user_rec.display_name,
    v_user_rec.short_name,
    v_user_rec.default_color,
    v_user_rec.avatar_url,
    'all_existing_and_future'
  )
  RETURNING id INTO v_host_participant_id;

  INSERT INTO public.user_statistics (user_id, rooms_hosted_count, rooms_participated_count)
  VALUES (v_user_id, 1, 1)
  ON CONFLICT (user_id) DO UPDATE
    SET rooms_hosted_count = public.user_statistics.rooms_hosted_count + 1,
        rooms_participated_count = public.user_statistics.rooms_participated_count + 1;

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
    v_room_id,
    v_host_participant_id,
    'user',
    'room_created',
    'room',
    v_room_id,
    jsonb_build_object('room_code', v_room_code, 'currency', upper(p_currency))
  );

  RETURN v_room_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Join Room (Clerk or Anonymous Guest, PIN Lockout 5 attempts / 15 min)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.join_room(
  p_room_id UUID,
  p_pin_secret TEXT DEFAULT NULL,
  p_invitation_token TEXT DEFAULT NULL,
  p_ticket_scope public.ticket_participation_scope DEFAULT 'all_existing_and_future'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_guest_id UUID;
  v_room RECORD;
  v_secret RECORD;
  v_invitation RECORD;
  v_existing_rp RECORD;
  v_participant_id UUID;
  v_display_name TEXT;
  v_short_name TEXT;
  v_color public.participant_color_token;
  v_avatar_url TEXT;
  v_token_hash TEXT;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  v_user_id := private.current_app_user_id();
  IF v_user_id IS NULL THEN
    v_guest_id := private.current_guest_identity_id();
  END IF;

  IF v_user_id IS NULL AND v_guest_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to join a room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.*
    INTO v_room
    FROM public.rooms r
   WHERE r.id = p_room_id
     FOR SHARE;

  IF v_room.id IS NULL THEN
    RAISE EXCEPTION 'Room not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF v_room.status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Cannot join an immutable room in status %', v_room.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_guest_id IS NOT NULL AND v_room.registration_requirement = 'obligatorio' THEN
    RAISE EXCEPTION 'This room requires a registered account'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Check existing participation
  IF v_user_id IS NOT NULL THEN
    SELECT * INTO v_existing_rp
      FROM public.room_participants rp
     WHERE rp.room_id = p_room_id AND rp.user_id = v_user_id;
  ELSE
    SELECT * INTO v_existing_rp
      FROM public.room_participants rp
     WHERE rp.room_id = p_room_id AND rp.guest_identity_id = v_guest_id;
  END IF;

  IF v_existing_rp.id IS NOT NULL THEN
    IF v_existing_rp.status = 'active' THEN
      RETURN v_existing_rp.id;
    ELSIF v_existing_rp.status = 'removed' THEN
      RAISE EXCEPTION 'Participant was removed from this room'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- Access mode verification
  IF v_room.access_mode = 'por_codigo' THEN
    SELECT * INTO v_secret
      FROM public.room_access_secrets ras
     WHERE ras.room_id = p_room_id
       FOR UPDATE;

    IF v_secret.room_id IS NULL THEN
      RAISE EXCEPTION 'Room PIN configuration missing';
    END IF;

    IF v_secret.pin_locked_until IS NOT NULL AND v_secret.pin_locked_until > v_now THEN
      RAISE EXCEPTION 'Too many failed PIN attempts. Try again later'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Reset counter atomically if previous lock expired
    IF v_secret.pin_locked_until IS NOT NULL AND v_secret.pin_locked_until <= v_now THEN
      UPDATE public.room_access_secrets
         SET failed_pin_attempts = 0,
             pin_locked_until = NULL
       WHERE room_id = p_room_id;
      v_secret.failed_pin_attempts := 0;
    END IF;

    IF p_pin_secret IS NULL OR extensions.crypt(p_pin_secret, v_secret.pin_hash) <> v_secret.pin_hash THEN
      UPDATE public.room_access_secrets
         SET failed_pin_attempts = failed_pin_attempts + 1,
             pin_locked_until = CASE
               WHEN failed_pin_attempts + 1 >= 5 THEN v_now + interval '15 minutes'
               ELSE NULL
             END
       WHERE room_id = p_room_id;

      RAISE EXCEPTION 'Invalid room PIN'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    UPDATE public.room_access_secrets
       SET failed_pin_attempts = 0,
           pin_locked_until = NULL
     WHERE room_id = p_room_id;

  ELSIF v_room.access_mode = 'solo_invitacion' THEN
    IF p_invitation_token IS NULL OR trim(p_invitation_token) = '' THEN
      RAISE EXCEPTION 'Invitation token is required'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    v_token_hash := encode(extensions.digest(p_invitation_token, 'sha256'), 'hex');

    SELECT * INTO v_invitation
      FROM public.room_invitations ri
     WHERE ri.room_id = p_room_id
       AND ri.token_hash = v_token_hash
       AND ri.revoked_at IS NULL
       AND (ri.expires_at IS NULL OR ri.expires_at > v_now)
       AND (ri.max_uses IS NULL OR ri.uses_count < ri.max_uses)
       FOR UPDATE;

    IF v_invitation.id IS NULL THEN
      RAISE EXCEPTION 'Invalid or expired invitation token'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    UPDATE public.room_invitations
       SET uses_count = uses_count + 1
     WHERE id = v_invitation.id;
  END IF;

  -- Load profile snapshot for room_participants
  IF v_user_id IS NOT NULL THEN
    SELECT u.display_name, u.short_name, u.default_color, u.avatar_url
      INTO v_display_name, v_short_name, v_color, v_avatar_url
      FROM public.users u
     WHERE u.id = v_user_id;
  ELSE
    SELECT gi.display_name, gi.short_name, gi.avatar_color, NULL
      INTO v_display_name, v_short_name, v_color, v_avatar_url
      FROM public.guest_identities gi
     WHERE gi.id = v_guest_id;
  END IF;

  IF v_existing_rp.id IS NOT NULL THEN
    UPDATE public.room_participants
       SET status = 'active',
           left_at = NULL,
           left_handling_strategy = NULL,
           ticket_participation_scope = p_ticket_scope,
           ticket_scope_effective_from = v_now
     WHERE id = v_existing_rp.id
     RETURNING id INTO v_participant_id;
  ELSE
    INSERT INTO public.room_participants (
      room_id,
      participant_kind,
      user_id,
      guest_identity_id,
      role,
      status,
      display_name,
      short_name,
      color_token,
      avatar_url,
      ticket_participation_scope,
      ticket_scope_effective_from
    )
    VALUES (
      p_room_id,
      CASE WHEN v_user_id IS NOT NULL THEN 'registered'::public.participant_kind ELSE 'guest'::public.participant_kind END,
      v_user_id,
      v_guest_id,
      'participant',
      'active',
      v_display_name,
      v_short_name,
      v_color,
      v_avatar_url,
      p_ticket_scope,
      v_now
    )
    RETURNING id INTO v_participant_id;

    IF v_user_id IS NOT NULL THEN
      INSERT INTO public.user_statistics (user_id, rooms_participated_count)
      VALUES (v_user_id, 1)
      ON CONFLICT (user_id) DO UPDATE
        SET rooms_participated_count = public.user_statistics.rooms_participated_count + 1;
    END IF;
  END IF;

  -- Populate ticket_participants for existing tickets if scope = all_existing_and_future
  IF p_ticket_scope = 'all_existing_and_future' THEN
    INSERT INTO public.ticket_participants (
      room_id,
      ticket_id,
      participant_id,
      is_eligible,
      inclusion_reason
    )
    SELECT p_room_id, t.id, v_participant_id, true, 'initial_scope'
      FROM public.tickets t
     WHERE t.room_id = p_room_id
    ON CONFLICT (ticket_id, participant_id) DO UPDATE
      SET is_eligible = true;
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
    p_room_id,
    v_participant_id,
    CASE WHEN v_user_id IS NOT NULL THEN 'user' ELSE 'guest' END,
    'participant_joined',
    'room_participant',
    v_participant_id,
    jsonb_build_object('scope', p_ticket_scope)
  );

  RETURN v_participant_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Upsert Item Consumption (Concurrent-Safe Row Locking — Rule 3, 4, 5, 6)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.upsert_item_consumption(
  p_ticket_item_id UUID,
  p_participant_id UUID,
  p_quantity NUMERIC(12, 4)
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item RECORD;
  v_room_status public.room_status;
  v_actor_rp_id UUID;
  v_is_host BOOLEAN;
  v_target_active BOOLEAN;
  v_is_eligible BOOLEAN;
  v_other_sum NUMERIC(12, 4);
  v_consumption_id UUID;
  v_source public.consumption_source;
BEGIN
  IF p_quantity < 0 THEN
    RAISE EXCEPTION 'Consumption quantity cannot be negative'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ti.id, ti.room_id, ti.ticket_id, ti.quantity
    INTO v_item
    FROM public.ticket_items ti
   WHERE ti.id = p_ticket_item_id
     FOR UPDATE;

  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'Ticket item not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT r.status
    INTO v_room_status
    FROM public.rooms r
   WHERE r.id = v_item.room_id
     FOR SHARE;

  IF v_room_status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Room is immutable in status %', v_room_status
      USING ERRCODE = 'check_violation';
  END IF;

  v_actor_rp_id := private.current_participant_id(v_item.room_id);
  v_is_host := private.is_room_host(v_item.room_id);

  IF v_actor_rp_id IS NULL THEN
    RAISE EXCEPTION 'Caller is not an active member of this room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT v_is_host AND v_actor_rp_id <> p_participant_id THEN
    RAISE EXCEPTION 'Participants can only modify their own consumptions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.room_participants rp
     WHERE rp.id = p_participant_id
       AND rp.room_id = v_item.room_id
       AND rp.status = 'active'
  ) INTO v_target_active;

  IF NOT v_target_active THEN
    RAISE EXCEPTION 'Target participant is not active in this room'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.ticket_participants tp
     WHERE tp.ticket_id = v_item.ticket_id
       AND tp.participant_id = p_participant_id
       AND tp.is_eligible = true
  ) INTO v_is_eligible;

  IF NOT v_is_eligible THEN
    RAISE EXCEPTION 'Target participant is not eligible for this ticket'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_quantity = 0 THEN
    DELETE FROM public.item_consumptions ic
     WHERE ic.ticket_item_id = p_ticket_item_id
       AND ic.participant_id = p_participant_id
     RETURNING ic.id INTO v_consumption_id;

    RETURN v_consumption_id;
  END IF;

  SELECT COALESCE(SUM(ic.quantity), 0)
    INTO v_other_sum
    FROM public.item_consumptions ic
   WHERE ic.ticket_item_id = p_ticket_item_id
     AND ic.participant_id <> p_participant_id;

  IF (v_other_sum + p_quantity) > v_item.quantity THEN
    RAISE EXCEPTION 'Assigned quantity (%) exceeds available item quantity (%)',
      (v_other_sum + p_quantity), v_item.quantity
      USING ERRCODE = 'check_violation';
  END IF;

  v_source := CASE
    WHEN v_is_host AND v_actor_rp_id <> p_participant_id THEN 'host_assigned'::public.consumption_source
    ELSE 'self_assigned'::public.consumption_source
  END;

  INSERT INTO public.item_consumptions (
    room_id,
    ticket_id,
    ticket_item_id,
    participant_id,
    updated_by_participant_id,
    quantity,
    assignment_source,
    allocation_status
  )
  VALUES (
    v_item.room_id,
    v_item.ticket_id,
    p_ticket_item_id,
    p_participant_id,
    v_actor_rp_id,
    p_quantity,
    v_source,
    'active'
  )
  ON CONFLICT (ticket_item_id, participant_id) DO UPDATE
    SET quantity = EXCLUDED.quantity,
        updated_by_participant_id = EXCLUDED.updated_by_participant_id,
        assignment_source = EXCLUDED.assignment_source,
        allocation_status = 'active'
  RETURNING id INTO v_consumption_id;

  RETURN v_consumption_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Update Ticket Item Quantity Safely (Host Only — Section 5.3)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_ticket_item_quantity(
  p_ticket_item_id UUID,
  p_new_quantity NUMERIC(12, 4),
  p_new_total_price_cents BIGINT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item RECORD;
  v_assigned_sum NUMERIC(12, 4);
BEGIN
  IF p_new_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be > 0'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ti.*
    INTO v_item
    FROM public.ticket_items ti
   WHERE ti.id = p_ticket_item_id
     FOR UPDATE;

  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'Ticket item not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_host(v_item.room_id) THEN
    RAISE EXCEPTION 'Only room host can edit ticket items'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(v_item.room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(SUM(ic.quantity), 0)
    INTO v_assigned_sum
    FROM public.item_consumptions ic
   WHERE ic.ticket_item_id = p_ticket_item_id;

  IF p_new_quantity < v_assigned_sum THEN
    RAISE EXCEPTION 'Cannot reduce quantity to % below already assigned consumptions (%)',
      p_new_quantity, v_assigned_sum
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.ticket_items
     SET quantity = p_new_quantity,
         total_price_cents = COALESCE(p_new_total_price_cents, total_price_cents)
   WHERE id = p_ticket_item_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Participant Leave / Removal Strategy (Rule 9 & Decision 6.2.3)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.remove_or_leave_participant(
  p_room_id UUID,
  p_participant_id UUID,
  p_target_status public.participant_status,
  p_strategy public.left_handling_strategy
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_rp_id UUID;
  v_is_host BOOLEAN;
  v_target RECORD;
BEGIN
  IF p_target_status NOT IN ('left', 'removed') THEN
    RAISE EXCEPTION 'Target status must be left or removed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT private.is_room_mutable(p_room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  v_actor_rp_id := private.current_participant_id(p_room_id);
  v_is_host := private.is_room_host(p_room_id);

  IF v_actor_rp_id IS NULL THEN
    RAISE EXCEPTION 'Not a room member'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT v_is_host AND (p_target_status = 'removed' OR v_actor_rp_id <> p_participant_id) THEN
    RAISE EXCEPTION 'Only host can remove participants or process another participant exit'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT *
    INTO v_target
    FROM public.room_participants rp
   WHERE rp.id = p_participant_id
     AND rp.room_id = p_room_id
     FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Participant not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF v_target.role = 'host' THEN
    RAISE EXCEPTION 'Active host cannot leave or be removed without transferring host role first'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_target.status <> 'active' THEN
    RAISE EXCEPTION 'Participant is already inactive (%)' , v_target.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_strategy = 'keep_consumptions' THEN
    UPDATE public.item_consumptions
       SET allocation_status = 'frozen'
     WHERE room_id = p_room_id
       AND participant_id = p_participant_id;
  ELSIF p_strategy IN ('release_consumptions', 'redistribute_remaining') THEN
    -- Preserves manual_expense_allocations intact (Decision 6.2.3)
    DELETE FROM public.item_consumptions
     WHERE room_id = p_room_id
       AND participant_id = p_participant_id;
  END IF;

  UPDATE public.room_participants
     SET status = p_target_status,
         left_at = pg_catalog.now(),
         left_handling_strategy = p_strategy
   WHERE id = p_participant_id;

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
    v_actor_rp_id,
    CASE WHEN private.current_app_user_id() IS NOT NULL THEN 'user' ELSE 'guest' END,
    'participant_' || p_target_status::text,
    'room_participant',
    p_participant_id,
    jsonb_build_object('strategy', p_strategy)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Transfer Room Host (Registered Active Participants Only — Decision 6.2.3)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.transfer_room_host(
  p_room_id UUID,
  p_target_participant_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room RECORD;
  v_old_host_rp_id UUID;
  v_target RECORD;
BEGIN
  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only current room host can transfer host role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_room
    FROM public.rooms r
   WHERE r.id = p_room_id
     FOR UPDATE;

  IF v_room.status = 'finalizada' THEN
    RAISE EXCEPTION 'Cannot transfer host on finalized room'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT rp.id INTO v_old_host_rp_id
    FROM public.room_participants rp
   WHERE rp.room_id = p_room_id
     AND rp.role = 'host'
     AND rp.status = 'active'
     FOR UPDATE;

  SELECT * INTO v_target
    FROM public.room_participants rp
   WHERE rp.id = p_target_participant_id
     AND rp.room_id = p_room_id
     FOR UPDATE;

  IF v_target.id IS NULL OR v_target.status <> 'active' OR v_target.participant_kind <> 'registered' THEN
    RAISE EXCEPTION 'Target must be an active registered participant in this room'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_target.id = v_old_host_rp_id THEN
    RAISE EXCEPTION 'Target is already the room host'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.room_participants
     SET role = 'participant'
   WHERE id = v_old_host_rp_id;

  UPDATE public.room_participants
     SET role = 'host'
   WHERE id = v_target.id;

  UPDATE public.rooms
     SET host_user_id = v_target.user_id,
         last_activity_at = pg_catalog.now()
   WHERE id = p_room_id;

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
    v_old_host_rp_id,
    'user',
    'host_transferred',
    'room',
    p_room_id,
    jsonb_build_object('new_host_participant_id', v_target.id, 'new_host_user_id', v_target.user_id)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Convert Guest to Registered User & Conflict Detection (Decision 3.7)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.convert_guest_to_user(
  p_guest_session_secret TEXT DEFAULT NULL,
  p_recovery_secret TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_guest_id UUID;
  v_session RECORD;
  v_secret_hash TEXT;
  v_rp RECORD;
  v_target_rp RECORD;
  v_room RECORD;
  v_eligibility_mismatch BOOLEAN;
  v_manual_conflict BOOLEAN;
  v_conflict_reason TEXT;
  v_migrated_count INTEGER := 0;
  v_merged_count INTEGER := 0;
  v_conflicts_count INTEGER := 0;
BEGIN
  v_user_id := private.current_app_user_id();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Registered Clerk authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_guest_session_secret IS NOT NULL AND trim(p_guest_session_secret) <> '' THEN
    v_secret_hash := encode(extensions.digest(p_guest_session_secret, 'sha256'), 'hex');
    SELECT gs.* INTO v_session
      FROM public.guest_sessions gs
     WHERE gs.session_token_hash = v_secret_hash
       AND gs.revoked_at IS NULL
       AND gs.expires_at > pg_catalog.now()
     LIMIT 1;
  ELSIF p_recovery_secret IS NOT NULL AND trim(p_recovery_secret) <> '' THEN
    v_secret_hash := encode(extensions.digest(p_recovery_secret, 'sha256'), 'hex');
    SELECT gs.* INTO v_session
      FROM public.guest_sessions gs
     WHERE gs.recovery_token_hash = v_secret_hash
       AND gs.revoked_at IS NULL
       AND gs.expires_at > pg_catalog.now()
     LIMIT 1;
  ELSE
    RAISE EXCEPTION 'Guest session secret or recovery secret is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_session.id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired guest session'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT gi.id INTO v_guest_id
    FROM public.guest_identities gi
   WHERE gi.id = v_session.guest_identity_id
     AND gi.converted_to_user_id IS NULL
     FOR UPDATE;

  IF v_guest_id IS NULL THEN
    RAISE EXCEPTION 'Guest identity already converted or missing'
      USING ERRCODE = 'check_violation';
  END IF;

  FOR v_rp IN
    SELECT rp.*
      FROM public.room_participants rp
     WHERE rp.guest_identity_id = v_guest_id
     ORDER BY rp.joined_at ASC
       FOR UPDATE
  LOOP
    SELECT r.* INTO v_room
      FROM public.rooms r
     WHERE r.id = v_rp.room_id
       FOR UPDATE;

    SELECT rp2.* INTO v_target_rp
      FROM public.room_participants rp2
     WHERE rp2.room_id = v_rp.room_id
       AND rp2.user_id = v_user_id
       FOR UPDATE;

    IF v_target_rp.id IS NULL THEN
      UPDATE public.room_participants
         SET participant_kind = 'registered',
             user_id = v_user_id,
             guest_identity_id = NULL
       WHERE id = v_rp.id;
      v_migrated_count := v_migrated_count + 1;
    ELSE
      -- Check if automatic merge is safe
      v_conflict_reason := NULL;

      IF v_room.status IN ('bloqueada', 'finalizada') THEN
        v_conflict_reason := 'room_immutable';
      ELSIF v_rp.status <> 'active' OR v_target_rp.status <> 'active' THEN
        v_conflict_reason := 'status_mismatch';
      ELSE
        SELECT EXISTS (
          SELECT 1
            FROM public.ticket_participants tp1
            FULL OUTER JOIN public.ticket_participants tp2
              ON tp1.ticket_id = tp2.ticket_id
             AND tp2.participant_id = v_target_rp.id
           WHERE (tp1.participant_id = v_rp.id OR tp2.participant_id = v_target_rp.id)
             AND COALESCE(tp1.is_eligible, false) IS DISTINCT FROM COALESCE(tp2.is_eligible, false)
        ) INTO v_eligibility_mismatch;

        IF v_eligibility_mismatch OR v_rp.ticket_participation_scope IS DISTINCT FROM v_target_rp.ticket_participation_scope THEN
          v_conflict_reason := 'eligibility_mismatch';
        ELSE
          SELECT (
            EXISTS (SELECT 1 FROM public.manual_expense_allocations mea WHERE mea.participant_id = v_rp.id)
            OR EXISTS (SELECT 1 FROM public.additional_concept_allocations aca WHERE aca.participant_id = v_rp.id)
          ) INTO v_manual_conflict;

          IF v_manual_conflict THEN
            v_conflict_reason := 'manual_allocations_conflict';
          END IF;
        END IF;
      END IF;

      IF v_conflict_reason IS NULL THEN
        -- Safe auto-merge
        PERFORM ti.id
          FROM public.ticket_items ti
          JOIN public.item_consumptions ic ON ic.ticket_item_id = ti.id
         WHERE ic.participant_id IN (v_rp.id, v_target_rp.id)
           FOR UPDATE;

        INSERT INTO public.item_consumptions (
          room_id, ticket_id, ticket_item_id, participant_id,
          updated_by_participant_id, quantity, assignment_source, allocation_status
        )
        SELECT
          ic.room_id, ic.ticket_id, ic.ticket_item_id, v_target_rp.id,
          v_target_rp.id, ic.quantity, ic.assignment_source, ic.allocation_status
        FROM public.item_consumptions ic
        WHERE ic.participant_id = v_rp.id
        ON CONFLICT (ticket_item_id, participant_id) DO UPDATE
          SET quantity = public.item_consumptions.quantity + EXCLUDED.quantity,
              updated_by_participant_id = v_target_rp.id;

        DELETE FROM public.item_consumptions WHERE participant_id = v_rp.id;
        DELETE FROM public.ticket_participants WHERE participant_id = v_rp.id;
        DELETE FROM public.room_participants WHERE id = v_rp.id;

        INSERT INTO public.room_events (
          room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
        ) VALUES (
          v_rp.room_id, v_target_rp.id, 'user', 'guest_merged', 'room_participant', v_target_rp.id,
          jsonb_build_object('source_guest_id', v_guest_id)
        );

        v_merged_count := v_merged_count + 1;
      ELSE
        -- Conflict: freeze guest participation and notify host
        IF v_rp.status = 'active' THEN
          UPDATE public.item_consumptions
             SET allocation_status = 'frozen'
           WHERE participant_id = v_rp.id;

          UPDATE public.room_participants
             SET status = 'left',
                 left_at = pg_catalog.now(),
                 left_handling_strategy = 'keep_consumptions'
           WHERE id = v_rp.id;
        END IF;

        INSERT INTO public.room_identity_conflicts (
          room_id,
          source_participant_id,
          target_participant_id,
          conflict_reason,
          status,
          conflict_details
        )
        VALUES (
          v_rp.room_id,
          v_rp.id,
          v_target_rp.id,
          v_conflict_reason,
          'pending_host_review',
          jsonb_build_object('guest_identity_id', v_guest_id, 'target_user_id', v_user_id)
        );

        INSERT INTO public.notifications (
          recipient_user_id, room_id, notification_type, title, body, action_path
        )
        VALUES (
          v_room.host_user_id,
          v_rp.room_id,
          'identity_conflict',
          'Conflicto de identidad detectado',
          'Un invitado se registró con una cuenta que ya participa en la sala.',
          '/rooms/' || v_rp.room_id::text
        );

        v_conflicts_count := v_conflicts_count + 1;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.guest_identities
     SET converted_to_user_id = v_user_id,
         converted_at = pg_catalog.now()
   WHERE id = v_guest_id;

  UPDATE public.guest_sessions
     SET revoked_at = pg_catalog.now()
   WHERE guest_identity_id = v_guest_id
     AND revoked_at IS NULL;

  UPDATE public.notifications
     SET recipient_user_id = v_user_id,
         recipient_guest_id = NULL
   WHERE recipient_guest_id = v_guest_id
     AND read_at IS NULL;

  RETURN jsonb_build_object(
    'migrated', v_migrated_count,
    'merged', v_merged_count,
    'conflicts', v_conflicts_count
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Resolve Identity Conflict (Host Only; Audit-Only on Finalized Rooms)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resolve_identity_conflict(
  p_conflict_id UUID,
  p_resolution public.conflict_status,
  p_resolution_action TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_conflict RECORD;
  v_room_status public.room_status;
  v_host_rp_id UUID;
BEGIN
  IF p_resolution NOT IN ('merged', 'kept_separate', 'rejected') THEN
    RAISE EXCEPTION 'Invalid conflict resolution status'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_conflict
    FROM public.room_identity_conflicts ric
   WHERE ric.id = p_conflict_id
     FOR UPDATE;

  IF v_conflict.id IS NULL THEN
    RAISE EXCEPTION 'Identity conflict not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_host(v_conflict.room_id) THEN
    RAISE EXCEPTION 'Only room host can resolve identity conflicts'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.status INTO v_room_status
    FROM public.rooms r
   WHERE r.id = v_conflict.room_id;

  v_host_rp_id := private.current_participant_id(v_conflict.room_id);

  -- In finalized rooms, resolution is strictly identity & audit only (Decision 6.2.4)
  UPDATE public.room_identity_conflicts
     SET status = p_resolution,
         resolved_by_participant_id = v_host_rp_id,
         resolution_action = p_resolution_action,
         resolved_at = pg_catalog.now()
   WHERE id = p_conflict_id;

  INSERT INTO public.room_events (
    room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
  )
  VALUES (
    v_conflict.room_id,
    v_host_rp_id,
    'user',
    'identity_conflict_resolved',
    'room_identity_conflict',
    p_conflict_id,
    jsonb_build_object('resolution', p_resolution, 'room_status', v_room_status)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Lock / Unlock Room (Host Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.lock_room(p_room_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room RECORD;
  v_host_rp_id UUID;
BEGIN
  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can lock room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF v_room.status NOT IN ('abierta', 'pendiente_revision') THEN
    RAISE EXCEPTION 'Room cannot be locked from status %', v_room.status
      USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);

  UPDATE public.rooms
     SET status = 'bloqueada',
         locked_at = pg_catalog.now(),
         last_activity_at = pg_catalog.now(),
         retention_warning_sent_at = NULL
   WHERE id = p_room_id;

  INSERT INTO public.room_events (
    room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id
  )
  VALUES (p_room_id, v_host_rp_id, 'user', 'room_locked', 'room', p_room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.unlock_room(
  p_room_id UUID,
  p_target_status public.room_status DEFAULT 'abierta'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room RECORD;
  v_host_rp_id UUID;
BEGIN
  IF p_target_status NOT IN ('abierta', 'pendiente_revision') THEN
    RAISE EXCEPTION 'Target status must be abierta or pendiente_revision'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can unlock room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF v_room.status <> 'bloqueada' THEN
    RAISE EXCEPTION 'Only blocked rooms can be unlocked'
      USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);

  UPDATE public.rooms
     SET status = p_target_status,
         locked_at = NULL,
         last_activity_at = pg_catalog.now(),
         retention_warning_sent_at = NULL
   WHERE id = p_room_id;

  INSERT INTO public.room_events (
    room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id
  )
  VALUES (p_room_id, v_host_rp_id, 'user', 'room_unlocked', 'room', p_room_id);
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. Finalize Room & Materialize Immutable Snapshots (Rule 13 & Decision 3.3)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.finalize_room(p_room_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room RECORD;
  v_host_rp_id UUID;
  v_snapshot_id UUID;
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_item RECORD;
  v_concept RECORD;
  v_explicit_qty NUMERIC;
  v_explicit_pool BIGINT;
  v_leftover_pool BIGINT;
  v_ids UUID[];
  v_weights NUMERIC[];
  v_alloc RECORD;
  v_concept_amount BIGINT;
  v_base_subtotal BIGINT;
  v_global_discount_cents BIGINT := 0;
  v_items_total BIGINT := 0;
  v_manual_total BIGINT := 0;
  v_taxes_total BIGINT := 0;
  v_tips_total BIGINT := 0;
  v_others_total BIGINT := 0;
  v_discounts_total BIGINT := 0;
  v_grand_total BIGINT := 0;
  v_ticket_count INTEGER := 0;
  v_rp RECORD;
BEGIN
  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can finalize room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_room
    FROM public.rooms r
   WHERE r.id = p_room_id
     FOR UPDATE;

  IF v_room.status = 'finalizada' THEN
    RAISE EXCEPTION 'Room is already finalized'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.room_identity_conflicts ric
     WHERE ric.room_id = p_room_id AND ric.status = 'pending_host_review'
  ) THEN
    RAISE EXCEPTION 'Resolve pending identity conflicts before finalizing room'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.tickets t
     WHERE t.room_id = p_room_id AND t.status = 'ocr_processing'
  ) THEN
    RAISE EXCEPTION 'Wait for OCR processing tickets to finish before finalizing'
      USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);

  CREATE TEMP TABLE tmp_pbal (
    participant_id UUID PRIMARY KEY,
    explicit_cents BIGINT NOT NULL DEFAULT 0,
    leftover_cents BIGINT NOT NULL DEFAULT 0,
    manual_cents BIGINT NOT NULL DEFAULT 0,
    taxes_cents BIGINT NOT NULL DEFAULT 0,
    tips_cents BIGINT NOT NULL DEFAULT 0,
    others_cents BIGINT NOT NULL DEFAULT 0,
    discounts_cents BIGINT NOT NULL DEFAULT 0,
    adj_cents INTEGER NOT NULL DEFAULT 0
  ) ON COMMIT DROP;

  INSERT INTO tmp_pbal (participant_id)
  SELECT rp.id FROM public.room_participants rp WHERE rp.room_id = p_room_id;

  -- 1. Ticket items: explicit consumptions + leftover automatic distribution
  FOR v_item IN
    SELECT ti.id, ti.ticket_id, ti.quantity, ti.total_price_cents
      FROM public.ticket_items ti
     WHERE ti.room_id = p_room_id
  LOOP
    v_items_total := v_items_total + v_item.total_price_cents;

    SELECT COALESCE(SUM(ic.quantity), 0)
      INTO v_explicit_qty
      FROM public.item_consumptions ic
     WHERE ic.ticket_item_id = v_item.id;

    IF v_explicit_qty > 0 THEN
      v_explicit_pool := floor((v_item.total_price_cents::numeric * v_explicit_qty) / v_item.quantity + 0.5)::bigint;
      IF v_explicit_pool > v_item.total_price_cents THEN
        v_explicit_pool := v_item.total_price_cents;
      END IF;

      SELECT array_agg(ic.participant_id ORDER BY ic.participant_id),
             array_agg(ic.quantity::numeric ORDER BY ic.participant_id)
        INTO v_ids, v_weights
        FROM public.item_consumptions ic
       WHERE ic.ticket_item_id = v_item.id;

      FOR v_alloc IN
        SELECT * FROM private.allocate_cents_hamilton(v_explicit_pool, v_weights, v_ids)
      LOOP
        UPDATE tmp_pbal
           SET explicit_cents = explicit_cents + v_alloc.allocated_cents,
               adj_cents = adj_cents + v_alloc.adjustment_cents
         WHERE participant_id = v_alloc.participant_id;
      END LOOP;
    ELSE
      v_explicit_pool := 0;
    END IF;

    v_leftover_pool := v_item.total_price_cents - v_explicit_pool;
    IF v_leftover_pool > 0 THEN
      SELECT array_agg(rp.id ORDER BY rp.id),
             array_agg(1::numeric ORDER BY rp.id)
        INTO v_ids, v_weights
        FROM public.ticket_participants tp
        JOIN public.room_participants rp ON rp.id = tp.participant_id
       WHERE tp.ticket_id = v_item.ticket_id
         AND tp.is_eligible = true
         AND rp.status = 'active';

      IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
        RAISE EXCEPTION 'Ticket % has leftover amount with 0 active eligible participants', v_item.ticket_id
          USING ERRCODE = 'check_violation';
      END IF;

      FOR v_alloc IN
        SELECT * FROM private.allocate_cents_hamilton(v_leftover_pool, v_weights, v_ids)
      LOOP
        UPDATE tmp_pbal
           SET leftover_cents = leftover_cents + v_alloc.allocated_cents,
               adj_cents = adj_cents + v_alloc.adjustment_cents
         WHERE participant_id = v_alloc.participant_id;
      END LOOP;
    END IF;
  END LOOP;

  -- 2. Manual expenses
  UPDATE tmp_pbal p
     SET manual_cents = p.manual_cents + sub.sum_cents
    FROM (
      SELECT mea.participant_id, COALESCE(SUM(mea.amount_cents), 0) AS sum_cents
        FROM public.manual_expense_allocations mea
       WHERE mea.room_id = p_room_id
       GROUP BY mea.participant_id
    ) sub
   WHERE p.participant_id = sub.participant_id;

  SELECT COALESCE(SUM(me.amount_cents), 0)
    INTO v_manual_total
    FROM public.manual_expenses me
   WHERE me.room_id = p_room_id;

  -- 3. Additional concepts (ticket-scoped first, then global: discounts before percentage tips)
  FOR v_concept IN
    SELECT ac.*
      FROM public.additional_concepts ac
     WHERE ac.room_id = p_room_id
     ORDER BY
       (ac.ticket_id IS NULL) ASC,
       (ac.concept_type = 'discount') DESC,
       ac.created_at ASC
  LOOP
    IF v_concept.ticket_id IS NOT NULL THEN
      SELECT COALESCE(SUM(ti.total_price_cents), 0)
        INTO v_base_subtotal
        FROM public.ticket_items ti
       WHERE ti.ticket_id = v_concept.ticket_id;
    ELSE
      v_base_subtotal := v_items_total;
      IF v_concept.concept_type = 'tip' AND v_concept.input_mode = 'percentage' THEN
        v_base_subtotal := GREATEST(0, v_base_subtotal - v_global_discount_cents);
      END IF;
    END IF;

    IF v_concept.input_mode = 'percentage' THEN
      v_concept_amount := floor((v_base_subtotal::numeric * v_concept.percentage_value) / 100.0 + 0.5)::bigint;
    ELSE
      v_concept_amount := v_concept.amount_cents;
    END IF;

    IF v_concept.ticket_id IS NULL AND v_concept.concept_type = 'discount' THEN
      v_global_discount_cents := v_global_discount_cents + v_concept_amount;
    END IF;

    IF v_concept.concept_type = 'tax' THEN v_taxes_total := v_taxes_total + v_concept_amount;
    ELSIF v_concept.concept_type = 'tip' THEN v_tips_total := v_tips_total + v_concept_amount;
    ELSIF v_concept.concept_type = 'other' THEN v_others_total := v_others_total + v_concept_amount;
    ELSIF v_concept.concept_type = 'discount' THEN v_discounts_total := v_discounts_total + v_concept_amount;
    END IF;

    IF v_concept_amount > 0 THEN
      IF v_concept.distribution_method = 'manual' THEN
        FOR v_alloc IN
          SELECT aca.participant_id, aca.final_allocated_cents AS allocated_cents, aca.cent_adjustment_cents AS adjustment_cents
            FROM public.additional_concept_allocations aca
           WHERE aca.additional_concept_id = v_concept.id
        LOOP
          UPDATE tmp_pbal
             SET taxes_cents = taxes_cents + CASE WHEN v_concept.concept_type = 'tax' THEN v_alloc.allocated_cents ELSE 0 END,
                 tips_cents = tips_cents + CASE WHEN v_concept.concept_type = 'tip' THEN v_alloc.allocated_cents ELSE 0 END,
                 others_cents = others_cents + CASE WHEN v_concept.concept_type = 'other' THEN v_alloc.allocated_cents ELSE 0 END,
                 discounts_cents = discounts_cents + CASE WHEN v_concept.concept_type = 'discount' THEN v_alloc.allocated_cents ELSE 0 END,
                 adj_cents = adj_cents + CASE WHEN v_concept.concept_type = 'discount' THEN -v_alloc.adjustment_cents ELSE v_alloc.adjustment_cents END
           WHERE participant_id = v_alloc.participant_id;
        END LOOP;
      ELSE
        -- Proportional or equal (equal includes only active eligible participants with net product consumption > 0)
        IF v_concept.ticket_id IS NOT NULL THEN
          SELECT array_agg(p.participant_id ORDER BY p.participant_id),
                 array_agg(
                   CASE
                     WHEN v_concept.distribution_method = 'equal' THEN 1::numeric
                     ELSE (p.explicit_cents + p.leftover_cents)::numeric
                   END ORDER BY p.participant_id
                 )
            INTO v_ids, v_weights
            FROM tmp_pbal p
            JOIN public.room_participants rp ON rp.id = p.participant_id
            JOIN public.ticket_participants tp ON tp.participant_id = p.participant_id AND tp.ticket_id = v_concept.ticket_id
           WHERE rp.status = 'active'
             AND tp.is_eligible = true
             AND (p.explicit_cents + p.leftover_cents) > 0;
        ELSE
          SELECT array_agg(p.participant_id ORDER BY p.participant_id),
                 array_agg(
                   CASE
                     WHEN v_concept.distribution_method = 'equal' THEN 1::numeric
                     ELSE (p.explicit_cents + p.leftover_cents)::numeric
                   END ORDER BY p.participant_id
                 )
            INTO v_ids, v_weights
            FROM tmp_pbal p
            JOIN public.room_participants rp ON rp.id = p.participant_id
           WHERE rp.status = 'active'
             AND (p.explicit_cents + p.leftover_cents) > 0;
        END IF;

        IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
          RAISE EXCEPTION 'No eligible participants with positive consumption for concept %', v_concept.id
            USING ERRCODE = 'check_violation';
        END IF;

        FOR v_alloc IN
          SELECT * FROM private.allocate_cents_hamilton(v_concept_amount, v_weights, v_ids)
        LOOP
          UPDATE tmp_pbal
             SET taxes_cents = taxes_cents + CASE WHEN v_concept.concept_type = 'tax' THEN v_alloc.allocated_cents ELSE 0 END,
                 tips_cents = tips_cents + CASE WHEN v_concept.concept_type = 'tip' THEN v_alloc.allocated_cents ELSE 0 END,
                 others_cents = others_cents + CASE WHEN v_concept.concept_type = 'other' THEN v_alloc.allocated_cents ELSE 0 END,
                 discounts_cents = discounts_cents + CASE WHEN v_concept.concept_type = 'discount' THEN v_alloc.allocated_cents ELSE 0 END,
                 adj_cents = adj_cents + CASE WHEN v_concept.concept_type = 'discount' THEN -v_alloc.adjustment_cents ELSE v_alloc.adjustment_cents END
           WHERE participant_id = v_alloc.participant_id;
        END LOOP;
      END IF;
    END IF;
  END LOOP;

  v_grand_total := GREATEST(0, v_items_total + v_manual_total + v_taxes_total + v_tips_total + v_others_total - v_discounts_total);

  INSERT INTO public.room_balance_snapshots (
    room_id,
    finalized_by_participant_id,
    currency,
    room_grand_total_cents,
    items_total_cents,
    manual_expenses_total_cents,
    taxes_total_cents,
    tips_total_cents,
    others_total_cents,
    discounts_total_cents
  )
  VALUES (
    p_room_id,
    v_host_rp_id,
    v_room.currency,
    v_grand_total,
    v_items_total,
    v_manual_total,
    v_taxes_total,
    v_tips_total,
    v_others_total,
    v_discounts_total
  )
  RETURNING id INTO v_snapshot_id;

  INSERT INTO public.participant_balance_snapshots (
    snapshot_id,
    room_id,
    participant_id,
    participant_name_snapshot,
    participant_color_snapshot,
    explicit_items_cents,
    leftover_items_cents,
    manual_expenses_cents,
    taxes_cents,
    tips_cents,
    others_cents,
    discounts_cents,
    cent_adjustment_cents,
    total_due_cents,
    breakdown_payload
  )
  SELECT
    v_snapshot_id,
    p_room_id,
    rp.id,
    rp.display_name,
    rp.color_token,
    p.explicit_cents,
    p.leftover_cents,
    p.manual_cents,
    p.taxes_cents,
    p.tips_cents,
    p.others_cents,
    p.discounts_cents,
    p.adj_cents,
    GREATEST(0, p.explicit_cents + p.leftover_cents + p.manual_cents + p.taxes_cents + p.tips_cents + p.others_cents - p.discounts_cents),
    jsonb_build_object(
      'explicit_items_cents', p.explicit_cents,
      'leftover_items_cents', p.leftover_cents,
      'manual_expenses_cents', p.manual_cents,
      'taxes_cents', p.taxes_cents,
      'tips_cents', p.tips_cents,
      'others_cents', p.others_cents,
      'discounts_cents', p.discounts_cents
    )
  FROM tmp_pbal p
  JOIN public.room_participants rp ON rp.id = p.participant_id;

  UPDATE public.rooms
     SET status = 'finalizada',
         locked_at = COALESCE(locked_at, v_now),
         finished_at = v_now,
         last_activity_at = v_now
   WHERE id = p_room_id;

  SELECT COUNT(*) INTO v_ticket_count FROM public.tickets t WHERE t.room_id = p_room_id;

  FOR v_rp IN
    SELECT rp.user_id, pbs.total_due_cents
      FROM public.room_participants rp
      JOIN public.participant_balance_snapshots pbs
        ON pbs.participant_id = rp.id AND pbs.snapshot_id = v_snapshot_id
     WHERE rp.room_id = p_room_id
       AND rp.participant_kind = 'registered'
       AND rp.user_id IS NOT NULL
  LOOP
    INSERT INTO public.user_statistics (user_id, rooms_finalized_count, tickets_shared_count)
    VALUES (v_rp.user_id, 1, v_ticket_count)
    ON CONFLICT (user_id) DO UPDATE
      SET rooms_finalized_count = public.user_statistics.rooms_finalized_count + 1,
          tickets_shared_count = public.user_statistics.tickets_shared_count + v_ticket_count;

    INSERT INTO public.user_currency_statistics (user_id, currency, finalized_rooms_count, cumulative_consumed_cents)
    VALUES (v_rp.user_id, v_room.currency, 1, v_rp.total_due_cents)
    ON CONFLICT (user_id, currency) DO UPDATE
      SET finalized_rooms_count = public.user_currency_statistics.finalized_rooms_count + 1,
          cumulative_consumed_cents = public.user_currency_statistics.cumulative_consumed_cents + v_rp.total_due_cents;
  END LOOP;

  INSERT INTO public.room_events (
    room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
  )
  VALUES (
    p_room_id, v_host_rp_id, 'user', 'room_finalized', 'room_balance_snapshot', v_snapshot_id,
    jsonb_build_object('grand_total_cents', v_grand_total, 'currency', v_room.currency)
  );

  RETURN v_snapshot_id;
END;
$$;

-- Restrict RPC execution strictly to authenticated role
REVOKE ALL ON FUNCTION public.create_room(TEXT, TEXT, CHAR, public.room_access_mode, public.room_registration_requirement, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_room(TEXT, TEXT, CHAR, public.room_access_mode, public.room_registration_requirement, BOOLEAN, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.join_room(UUID, TEXT, TEXT, public.ticket_participation_scope) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_room(UUID, TEXT, TEXT, public.ticket_participation_scope) TO authenticated;

REVOKE ALL ON FUNCTION public.upsert_item_consumption(UUID, UUID, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_item_consumption(UUID, UUID, NUMERIC) TO authenticated;

REVOKE ALL ON FUNCTION public.update_ticket_item_quantity(UUID, NUMERIC, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_ticket_item_quantity(UUID, NUMERIC, BIGINT) TO authenticated;

REVOKE ALL ON FUNCTION public.remove_or_leave_participant(UUID, UUID, public.participant_status, public.left_handling_strategy) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_or_leave_participant(UUID, UUID, public.participant_status, public.left_handling_strategy) TO authenticated;

REVOKE ALL ON FUNCTION public.transfer_room_host(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_room_host(UUID, UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.convert_guest_to_user(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_guest_to_user(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_identity_conflict(UUID, public.conflict_status, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_identity_conflict(UUID, public.conflict_status, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.lock_room(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lock_room(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.unlock_room(UUID, public.room_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unlock_room(UUID, public.room_status) TO authenticated;

REVOKE ALL ON FUNCTION public.finalize_room(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_room(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. PIN-Rate-Limit-Safe Join Wrapper (Commits failed_pin_attempts cleanly)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.attempt_join_room(
  p_room_id UUID,
  p_pin_secret TEXT DEFAULT NULL,
  p_invitation_token TEXT DEFAULT NULL,
  p_ticket_scope public.ticket_participation_scope DEFAULT 'all_existing_and_future'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_guest_id UUID;
  v_room RECORD;
  v_secret RECORD;
  v_invitation RECORD;
  v_existing_rp RECORD;
  v_participant_id UUID;
  v_display_name TEXT;
  v_short_name TEXT;
  v_color public.participant_color_token;
  v_avatar_url TEXT;
  v_token_hash TEXT;
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_next_attempts INTEGER;
  v_locked_until TIMESTAMPTZ;
BEGIN
  v_user_id := private.current_app_user_id();
  IF v_user_id IS NULL THEN
    v_guest_id := private.current_guest_identity_id();
  END IF;

  IF v_user_id IS NULL AND v_guest_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to join a room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.* INTO v_room FROM public.rooms r WHERE r.id = p_room_id FOR SHARE;
  IF v_room.id IS NULL THEN
    RAISE EXCEPTION 'Room not found' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_room.status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Cannot join an immutable room in status %', v_room.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_guest_id IS NOT NULL AND v_room.registration_requirement = 'obligatorio' THEN
    RAISE EXCEPTION 'This room requires a registered account'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_user_id IS NOT NULL THEN
    SELECT * INTO v_existing_rp FROM public.room_participants rp WHERE rp.room_id = p_room_id AND rp.user_id = v_user_id;
  ELSE
    SELECT * INTO v_existing_rp FROM public.room_participants rp WHERE rp.room_id = p_room_id AND rp.guest_identity_id = v_guest_id;
  END IF;

  IF v_existing_rp.id IS NOT NULL THEN
    IF v_existing_rp.status = 'active' THEN
      RETURN jsonb_build_object('ok', true, 'participant_id', v_existing_rp.id);
    ELSIF v_existing_rp.status = 'removed' THEN
      RAISE EXCEPTION 'Participant was removed from this room' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF v_room.access_mode = 'por_codigo' THEN
    SELECT * INTO v_secret FROM public.room_access_secrets ras WHERE ras.room_id = p_room_id FOR UPDATE;
    IF v_secret.room_id IS NULL THEN
      RAISE EXCEPTION 'Room PIN configuration missing';
    END IF;

    IF v_secret.pin_locked_until IS NOT NULL AND v_secret.pin_locked_until > v_now THEN
      RETURN jsonb_build_object('ok', false, 'error', 'pin_locked', 'locked_until', v_secret.pin_locked_until);
    END IF;

    IF v_secret.pin_locked_until IS NOT NULL AND v_secret.pin_locked_until <= v_now THEN
      UPDATE public.room_access_secrets SET failed_pin_attempts = 0, pin_locked_until = NULL WHERE room_id = p_room_id;
      v_secret.failed_pin_attempts := 0;
    END IF;

    IF p_pin_secret IS NULL OR extensions.crypt(p_pin_secret, v_secret.pin_hash) <> v_secret.pin_hash THEN
      v_next_attempts := v_secret.failed_pin_attempts + 1;
      v_locked_until := CASE WHEN v_next_attempts >= 5 THEN v_now + interval '15 minutes' ELSE NULL END;

      UPDATE public.room_access_secrets
         SET failed_pin_attempts = v_next_attempts,
             pin_locked_until = v_locked_until
       WHERE room_id = p_room_id;

      RETURN jsonb_build_object(
        'ok', false,
        'error', CASE WHEN v_locked_until IS NOT NULL THEN 'pin_locked' ELSE 'invalid_pin' END,
        'failed_attempts', v_next_attempts,
        'locked_until', v_locked_until
      );
    END IF;

    UPDATE public.room_access_secrets SET failed_pin_attempts = 0, pin_locked_until = NULL WHERE room_id = p_room_id;
  ELSIF v_room.access_mode = 'solo_invitacion' THEN
    IF p_invitation_token IS NULL OR trim(p_invitation_token) = '' THEN
      RAISE EXCEPTION 'Invitation token is required' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_token_hash := encode(extensions.digest(p_invitation_token, 'sha256'), 'hex');
    SELECT * INTO v_invitation
      FROM public.room_invitations ri
     WHERE ri.room_id = p_room_id
       AND ri.token_hash = v_token_hash
       AND ri.revoked_at IS NULL
       AND (ri.expires_at IS NULL OR ri.expires_at > v_now)
       AND (ri.max_uses IS NULL OR ri.uses_count < ri.max_uses)
       FOR UPDATE;
    IF v_invitation.id IS NULL THEN
      RAISE EXCEPTION 'Invalid or expired invitation token' USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE public.room_invitations SET uses_count = uses_count + 1 WHERE id = v_invitation.id;
  END IF;

  IF v_user_id IS NOT NULL THEN
    SELECT u.display_name, u.short_name, u.default_color, u.avatar_url
      INTO v_display_name, v_short_name, v_color, v_avatar_url
      FROM public.users u WHERE u.id = v_user_id;
  ELSE
    SELECT gi.display_name, gi.short_name, gi.avatar_color, NULL
      INTO v_display_name, v_short_name, v_color, v_avatar_url
      FROM public.guest_identities gi WHERE gi.id = v_guest_id;
  END IF;

  IF v_existing_rp.id IS NOT NULL THEN
    UPDATE public.room_participants
       SET status = 'active', left_at = NULL, left_handling_strategy = NULL,
           ticket_participation_scope = p_ticket_scope, ticket_scope_effective_from = v_now
     WHERE id = v_existing_rp.id
     RETURNING id INTO v_participant_id;
  ELSE
    INSERT INTO public.room_participants (
      room_id, participant_kind, user_id, guest_identity_id, role, status,
      display_name, short_name, color_token, avatar_url, ticket_participation_scope, ticket_scope_effective_from
    )
    VALUES (
      p_room_id,
      CASE WHEN v_user_id IS NOT NULL THEN 'registered'::public.participant_kind ELSE 'guest'::public.participant_kind END,
      v_user_id, v_guest_id, 'participant', 'active',
      v_display_name, v_short_name, v_color, v_avatar_url, p_ticket_scope, v_now
    )
    RETURNING id INTO v_participant_id;

    IF v_user_id IS NOT NULL THEN
      INSERT INTO public.user_statistics (user_id, rooms_participated_count)
      VALUES (v_user_id, 1)
      ON CONFLICT (user_id) DO UPDATE
        SET rooms_participated_count = public.user_statistics.rooms_participated_count + 1;
    END IF;
  END IF;

  IF p_ticket_scope = 'all_existing_and_future' THEN
    INSERT INTO public.ticket_participants (room_id, ticket_id, participant_id, is_eligible, inclusion_reason)
    SELECT p_room_id, t.id, v_participant_id, true, 'initial_scope'
      FROM public.tickets t WHERE t.room_id = p_room_id
    ON CONFLICT (ticket_id, participant_id) DO UPDATE SET is_eligible = true;
  END IF;

  INSERT INTO public.room_events (room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload)
  VALUES (
    p_room_id, v_participant_id,
    CASE WHEN v_user_id IS NOT NULL THEN 'user' ELSE 'guest' END,
    'participant_joined', 'room_participant', v_participant_id,
    jsonb_build_object('scope', p_ticket_scope)
  );

  RETURN jsonb_build_object('ok', true, 'participant_id', v_participant_id);
END;
$$;

REVOKE ALL ON FUNCTION public.attempt_join_room(UUID, TEXT, TEXT, public.ticket_participation_scope) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attempt_join_room(UUID, TEXT, TEXT, public.ticket_participation_scope) TO authenticated;
