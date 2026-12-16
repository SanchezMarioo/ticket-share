-- ============================================================================
-- TicketShare — Migration 008: Guest Conversion Idempotency & Immutable Rooms
-- Fixes:
--   1. Preserves bloqueada/finalizada rooms without touching item_consumptions
--      or room_participants when a conflict is detected (avoids assert_room_mutable error).
--   2. Makes convert_guest_to_user() idempotent when repeated by the same Clerk user
--      (returns already_converted = true), while rejecting reuse by a different user.
--   3. Ensures private.merge_or_conflict_guest_room() exists in clean installs too.
-- ============================================================================

CREATE OR REPLACE FUNCTION private.merge_or_conflict_guest_room(
  p_room_id UUID,
  p_source_rp_id UUID,
  p_target_rp_id UUID,
  p_guest_id UUID,
  p_user_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room RECORD;
  v_rp RECORD;
  v_target_rp RECORD;
  v_eligibility_mismatch BOOLEAN;
  v_manual_conflict BOOLEAN;
  v_overlap_consumptions BOOLEAN;
  v_conflict_reason TEXT := NULL;
BEGIN
  SELECT r.* INTO v_room FROM public.rooms r WHERE r.id = p_room_id FOR UPDATE;
  SELECT rp.* INTO v_rp FROM public.room_participants rp WHERE rp.id = p_source_rp_id FOR UPDATE;
  SELECT rp2.* INTO v_target_rp FROM public.room_participants rp2 WHERE rp2.id = p_target_rp_id FOR UPDATE;

  IF v_room.status IN ('bloqueada', 'finalizada') THEN
    v_conflict_reason := 'room_immutable';
  ELSIF v_rp.status <> 'active' OR v_target_rp.status <> 'active' THEN
    v_conflict_reason := 'status_mismatch';
  ELSE
    SELECT EXISTS (
      SELECT 1
        FROM public.tickets t
        LEFT JOIN public.ticket_participants tp1 ON tp1.ticket_id = t.id AND tp1.participant_id = v_rp.id
        LEFT JOIN public.ticket_participants tp2 ON tp2.ticket_id = t.id AND tp2.participant_id = v_target_rp.id
       WHERE t.room_id = p_room_id
         AND COALESCE(tp1.is_eligible, false) IS DISTINCT FROM COALESCE(tp2.is_eligible, false)
    ) INTO v_eligibility_mismatch;

    IF v_eligibility_mismatch OR v_rp.ticket_participation_scope IS DISTINCT FROM v_target_rp.ticket_participation_scope THEN
      v_conflict_reason := 'eligibility_mismatch';
    ELSE
      SELECT (
        EXISTS (SELECT 1 FROM public.manual_expense_allocations mea WHERE mea.room_id = p_room_id AND mea.participant_id = v_rp.id)
        OR EXISTS (SELECT 1 FROM public.additional_concept_allocations aca WHERE aca.room_id = p_room_id AND aca.participant_id = v_rp.id)
      ) INTO v_manual_conflict;

      SELECT EXISTS (
        SELECT 1
          FROM public.item_consumptions ic1
          JOIN public.item_consumptions ic2
            ON ic1.ticket_item_id = ic2.ticket_item_id
         WHERE ic1.room_id = p_room_id
           AND ic1.participant_id = v_rp.id
           AND ic2.participant_id = v_target_rp.id
      ) INTO v_overlap_consumptions;

      IF v_manual_conflict OR v_overlap_consumptions THEN
        v_conflict_reason := 'manual_allocations_conflict';
      END IF;
    END IF;
  END IF;

  IF v_conflict_reason IS NULL THEN
    -- Move non-overlapping item_consumptions in place (preserves Rule 6 sum)
    UPDATE public.item_consumptions
       SET participant_id = v_target_rp.id,
           updated_by_participant_id = v_target_rp.id
     WHERE room_id = p_room_id
       AND participant_id = v_rp.id;

    UPDATE public.ticket_participants
       SET is_eligible = false
     WHERE room_id = p_room_id
       AND participant_id = v_rp.id;

    UPDATE public.room_participants
       SET participant_kind = 'managed',
           guest_identity_id = NULL,
           status = 'removed',
           left_at = pg_catalog.now(),
           left_handling_strategy = 'release_consumptions'
     WHERE id = v_rp.id;

    INSERT INTO public.room_events (
      room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
    ) VALUES (
      p_room_id, v_target_rp.id, 'user', 'guest_merged', 'room_participant', v_target_rp.id,
      jsonb_build_object('source_guest_id', p_guest_id, 'merged_from_participant_id', v_rp.id)
    );
    RETURN 'merged';
  ELSE
    -- Only freeze mutable rooms; bloqueada/finalizada rooms must remain untouched
    IF v_room.status NOT IN ('bloqueada', 'finalizada') AND v_rp.status = 'active' THEN
      UPDATE public.item_consumptions
         SET allocation_status = 'frozen'
       WHERE room_id = p_room_id
         AND participant_id = v_rp.id;

      UPDATE public.room_participants
         SET status = 'left',
             left_at = pg_catalog.now(),
             left_handling_strategy = 'keep_consumptions'
       WHERE id = v_rp.id;
    END IF;

    INSERT INTO public.room_identity_conflicts (
      room_id, source_participant_id, target_participant_id, conflict_reason, status, conflict_details
    )
    VALUES (
      p_room_id, v_rp.id, v_target_rp.id, v_conflict_reason, 'pending_host_review',
      jsonb_build_object('guest_identity_id', p_guest_id, 'target_user_id', p_user_id)
    );

    INSERT INTO public.notifications (
      recipient_user_id, room_id, notification_type, title, body, action_path
    )
    VALUES (
      v_room.host_user_id, p_room_id, 'identity_conflict',
      'Conflicto de identidad detectado',
      'Un invitado se registró con una cuenta que ya participa en la sala.',
      '/rooms/' || p_room_id::text
    );
    RETURN 'conflict';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.merge_or_conflict_guest_room(UUID, UUID, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;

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
  v_guest RECORD;
  v_session RECORD;
  v_secret_hash TEXT;
  v_rp RECORD;
  v_target_rp RECORD;
  v_res TEXT;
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
       AND gs.expires_at > pg_catalog.now()
     LIMIT 1;
  ELSIF p_recovery_secret IS NOT NULL AND trim(p_recovery_secret) <> '' THEN
    v_secret_hash := encode(extensions.digest(p_recovery_secret, 'sha256'), 'hex');
    SELECT gs.* INTO v_session
      FROM public.guest_sessions gs
     WHERE gs.recovery_token_hash = v_secret_hash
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

  SELECT gi.id, gi.converted_to_user_id
    INTO v_guest
    FROM public.guest_identities gi
   WHERE gi.id = v_session.guest_identity_id
     FOR UPDATE;

  IF v_guest.id IS NULL THEN
    RAISE EXCEPTION 'Guest identity not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Idempotent repeat by the same target Clerk user
  IF v_guest.converted_to_user_id = v_user_id THEN
    RETURN jsonb_build_object(
      'migrated', 0,
      'merged', 0,
      'conflicts', 0,
      'already_converted', true
    );
  END IF;

  -- Reject if converted to a different user or session was revoked for another reason
  IF v_guest.converted_to_user_id IS NOT NULL OR v_session.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid or already converted guest session'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  FOR v_rp IN
    SELECT rp.*
      FROM public.room_participants rp
     WHERE rp.guest_identity_id = v_guest.id
     ORDER BY rp.joined_at ASC
       FOR UPDATE
  LOOP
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
      v_res := private.merge_or_conflict_guest_room(
        v_rp.room_id,
        v_rp.id,
        v_target_rp.id,
        v_guest.id,
        v_user_id
      );
      IF v_res = 'merged' THEN
        v_merged_count := v_merged_count + 1;
      ELSE
        v_conflicts_count := v_conflicts_count + 1;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.guest_identities
     SET converted_to_user_id = v_user_id,
         converted_at = pg_catalog.now()
   WHERE id = v_guest.id;

  UPDATE public.guest_sessions
     SET revoked_at = pg_catalog.now()
   WHERE guest_identity_id = v_guest.id
     AND revoked_at IS NULL;

  UPDATE public.notifications
     SET recipient_user_id = v_user_id,
         recipient_guest_id = NULL
   WHERE recipient_guest_id = v_guest.id
     AND read_at IS NULL;

  RETURN jsonb_build_object(
    'migrated', v_migrated_count,
    'merged', v_merged_count,
    'conflicts', v_conflicts_count,
    'already_converted', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.convert_guest_to_user(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_guest_to_user(TEXT, TEXT) TO authenticated;
