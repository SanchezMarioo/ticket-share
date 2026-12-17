-- ============================================================================
-- TicketShare - Phase 15: Participant Confirmations, Automatic Invalidation,
-- Hardened Immutability & Snapshot History Access
-- ============================================================================
-- Preserves all closed financial invariants from Migration 007 while adding:
-- 1. Confirmation invalidation tracking (`confirmation_invalidated_at`) on
--    `public.room_participants` + atomic SQL triggers on `item_consumptions`
--    and `ticket_items`.
-- 2. Dedicated confirmation RPCs (`update_own_confirmation`,
--    `update_managed_participant_confirmation`, updated
--    `update_guest_own_confirmation`) emitting `room_events` + Realtime.
-- 3. Strict tamper-prevention triggers on `room_balance_snapshots`,
--    `participant_balance_snapshots`, `rooms` lifecycle, and direct
--    `room_participants` updates.
-- 4. Frozen historical details (`snapshot_details` & enriched
--    `breakdown_payload`) in `finalize_room(p_room_id)`, plus draft/OCR check.
-- 5. Guest snapshot read RPC (`get_guest_room_balance_snapshot`) and updated
--    `get_guest_room_detail` exposing `confirmation_invalidated_at`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Schema Extensions (Non-Destructive Additive Columns)
-- ----------------------------------------------------------------------------

ALTER TABLE public.room_participants
  ADD COLUMN IF NOT EXISTS confirmation_invalidated_at TIMESTAMPTZ NULL;

ALTER TABLE public.room_participants
  DROP CONSTRAINT IF EXISTS chk_rp_confirmation_invalidated_consistency;

ALTER TABLE public.room_participants
  ADD CONSTRAINT chk_rp_confirmation_invalidated_consistency CHECK (
    NOT (
      confirmation_status = 'confirmed'
      AND confirmation_invalidated_at IS NOT NULL
    )
  );

ALTER TABLE public.room_balance_snapshots
  ADD COLUMN IF NOT EXISTS snapshot_details JSONB NULL;

-- ----------------------------------------------------------------------------
-- 2. Automatic Confirmation Invalidation Triggers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.invalidate_confirmation_on_consumption_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_id UUID;
  v_ticket_id UUID;
  v_item_id UUID;
  v_participant_id UUID;
  v_actor_rp_id UUID;
  v_room_status public.room_status;
  v_ticket_status public.ticket_status;
  v_actor_kind public.participant_kind;
  v_invalidated_id UUID;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.quantity IS NOT DISTINCT FROM OLD.quantity THEN
    -- Ignore non-quantity metadata updates (e.g. freezing allocation_status on exit)
    RETURN NULL;
  END IF;

  v_room_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.room_id ELSE NEW.room_id END;
  v_ticket_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.ticket_id ELSE NEW.ticket_id END;
  v_item_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.ticket_item_id ELSE NEW.ticket_item_id END;
  v_participant_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.participant_id ELSE NEW.participant_id END;
  v_actor_rp_id := CASE
    WHEN TG_OP = 'DELETE' THEN COALESCE(OLD.updated_by_participant_id, v_participant_id)
    ELSE COALESCE(NEW.updated_by_participant_id, v_participant_id)
  END;

  SELECT r.status
    INTO v_room_status
    FROM public.rooms r
   WHERE r.id = v_room_id;

  IF v_room_status IS NULL OR v_room_status IN ('bloqueada', 'finalizada') THEN
    RETURN NULL;
  END IF;

  SELECT t.status
    INTO v_ticket_status
    FROM public.tickets t
   WHERE t.id = v_ticket_id;

  -- Unpublished drafts/OCR adjustments cannot affect participant confirmations
  IF v_ticket_status IS NOT NULL AND v_ticket_status IN ('draft', 'ocr_processing') THEN
    RETURN NULL;
  END IF;

  UPDATE public.room_participants rp
     SET confirmation_status = 'pending',
         confirmed_at = NULL,
         confirmation_invalidated_at = v_now
   WHERE rp.id = v_participant_id
     AND rp.room_id = v_room_id
     AND rp.status = 'active'
     AND rp.confirmation_status = 'confirmed'
  RETURNING rp.id INTO v_invalidated_id;

  IF v_invalidated_id IS NOT NULL THEN
    IF TG_OP = 'DELETE' THEN
      v_actor_rp_id := COALESCE(private.current_participant_id(v_room_id), v_actor_rp_id);
    END IF;

    SELECT rp.participant_kind
      INTO v_actor_kind
      FROM public.room_participants rp
     WHERE rp.id = v_actor_rp_id;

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
      v_actor_rp_id,
      CASE WHEN v_actor_kind = 'guest' THEN 'guest' ELSE 'user' END,
      'participant_confirmation_invalidated',
      'room_participant',
      v_participant_id,
      jsonb_build_object(
        'reason', 'consumption_changed',
        'ticket_id', v_ticket_id,
        'ticket_item_id', v_item_id,
        'target_participant_id', v_participant_id
      )
    );
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.invalidate_confirmation_on_consumption_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ic_invalidate_confirmation ON public.item_consumptions;
CREATE TRIGGER trg_ic_invalidate_confirmation
  AFTER INSERT OR UPDATE OF quantity OR DELETE ON public.item_consumptions
  FOR EACH ROW EXECUTE FUNCTION private.invalidate_confirmation_on_consumption_change();

CREATE OR REPLACE FUNCTION private.invalidate_confirmation_on_ticket_item_edit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_status public.room_status;
  v_ticket_status public.ticket_status;
  v_actor_rp_id UUID;
  v_rp RECORD;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF NEW.quantity IS NOT DISTINCT FROM OLD.quantity
     AND NEW.total_price_cents IS NOT DISTINCT FROM OLD.total_price_cents THEN
    RETURN NULL;
  END IF;

  SELECT r.status
    INTO v_room_status
    FROM public.rooms r
   WHERE r.id = NEW.room_id;

  IF v_room_status IS NULL OR v_room_status IN ('bloqueada', 'finalizada') THEN
    RETURN NULL;
  END IF;

  SELECT t.status
    INTO v_ticket_status
    FROM public.tickets t
   WHERE t.id = NEW.ticket_id;

  -- Only active published tickets with existing consumptions invalidate affected confirmed participants
  IF v_ticket_status IS DISTINCT FROM 'active' THEN
    RETURN NULL;
  END IF;

  v_actor_rp_id := private.current_participant_id(NEW.room_id);

  FOR v_rp IN
    SELECT DISTINCT rp.id
      FROM public.item_consumptions ic
      JOIN public.room_participants rp ON rp.id = ic.participant_id
     WHERE ic.ticket_item_id = NEW.id
       AND rp.room_id = NEW.room_id
       AND rp.status = 'active'
       AND rp.confirmation_status = 'confirmed'
  LOOP
    UPDATE public.room_participants rp
       SET confirmation_status = 'pending',
           confirmed_at = NULL,
           confirmation_invalidated_at = v_now
     WHERE rp.id = v_rp.id
       AND rp.confirmation_status = 'confirmed';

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
      NEW.room_id,
      v_actor_rp_id,
      CASE WHEN v_actor_rp_id IS NULL THEN 'system' ELSE 'user' END,
      'participant_confirmation_invalidated',
      'room_participant',
      v_rp.id,
      jsonb_build_object(
        'reason', 'ticket_item_updated',
        'ticket_id', NEW.ticket_id,
        'ticket_item_id', NEW.id,
        'target_participant_id', v_rp.id
      )
    );
  END LOOP;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.invalidate_confirmation_on_ticket_item_edit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ti_invalidate_confirmation ON public.ticket_items;
CREATE TRIGGER trg_ti_invalidate_confirmation
  AFTER UPDATE OF quantity, total_price_cents ON public.ticket_items
  FOR EACH ROW EXECUTE FUNCTION private.invalidate_confirmation_on_ticket_item_edit();

-- ----------------------------------------------------------------------------
-- 3. Transactional Confirmation RPCs (Registered, Host->Managed, Guest)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_own_confirmation(
  p_room_id UUID,
  p_confirmation_status public.confirmation_status
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_status public.room_status;
  v_actor_rp_id UUID;
  v_rp RECORD;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF p_room_id IS NULL OR p_confirmation_status IS NULL THEN
    RAISE EXCEPTION 'Invalid confirmation arguments'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT r.status
    INTO v_room_status
    FROM public.rooms r
   WHERE r.id = p_room_id
     FOR SHARE;

  IF v_room_status IS NULL OR v_room_status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Room is immutable or not found'
      USING ERRCODE = 'check_violation';
  END IF;

  v_actor_rp_id := private.current_participant_id(p_room_id);
  IF v_actor_rp_id IS NULL THEN
    RAISE EXCEPTION 'Caller is not an active member of this room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT rp.id, rp.confirmation_status, rp.confirmation_invalidated_at
    INTO v_rp
    FROM public.room_participants rp
   WHERE rp.id = v_actor_rp_id
     AND rp.room_id = p_room_id
     AND rp.status = 'active'
     FOR UPDATE;

  IF v_rp.id IS NULL THEN
    RAISE EXCEPTION 'Caller is not an active participant in this room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Idempotent repeat confirmation / pending check
  IF v_rp.confirmation_status = p_confirmation_status THEN
    RETURN true;
  END IF;

  UPDATE public.room_participants rp
     SET confirmation_status = p_confirmation_status,
         confirmed_at = CASE WHEN p_confirmation_status = 'confirmed' THEN v_now ELSE NULL END,
         confirmation_invalidated_at = CASE
           WHEN p_confirmation_status = 'confirmed' THEN NULL
           ELSE rp.confirmation_invalidated_at
         END
   WHERE rp.id = v_rp.id;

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
    'user',
    CASE
      WHEN p_confirmation_status = 'confirmed' THEN 'participant_confirmed'
      ELSE 'participant_unconfirmed'
    END,
    'room_participant',
    v_rp.id,
    jsonb_build_object('target_participant_id', v_rp.id)
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.update_own_confirmation(UUID, public.confirmation_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_own_confirmation(UUID, public.confirmation_status) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_managed_participant_confirmation(
  p_room_id UUID,
  p_participant_id UUID,
  p_confirmation_status public.confirmation_status
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_status public.room_status;
  v_host_rp_id UUID;
  v_target RECORD;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF p_room_id IS NULL OR p_participant_id IS NULL OR p_confirmation_status IS NULL THEN
    RAISE EXCEPTION 'Invalid confirmation arguments'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can update managed participant confirmation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.status
    INTO v_room_status
    FROM public.rooms r
   WHERE r.id = p_room_id
     FOR SHARE;

  IF v_room_status IS NULL OR v_room_status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Room is immutable or not found'
      USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);

  SELECT rp.id, rp.participant_kind, rp.status, rp.confirmation_status, rp.display_name
    INTO v_target
    FROM public.room_participants rp
   WHERE rp.id = p_participant_id
     AND rp.room_id = p_room_id
     FOR UPDATE;

  IF v_target.id IS NULL OR v_target.participant_kind <> 'managed' OR v_target.status <> 'active' THEN
    RAISE EXCEPTION 'Target must be an active managed participant in this room'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_target.confirmation_status = p_confirmation_status THEN
    RETURN true;
  END IF;

  UPDATE public.room_participants rp
     SET confirmation_status = p_confirmation_status,
         confirmed_at = CASE WHEN p_confirmation_status = 'confirmed' THEN v_now ELSE NULL END,
         confirmation_invalidated_at = CASE
           WHEN p_confirmation_status = 'confirmed' THEN NULL
           ELSE rp.confirmation_invalidated_at
         END
   WHERE rp.id = v_target.id;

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
    v_host_rp_id,
    'user',
    CASE
      WHEN p_confirmation_status = 'confirmed' THEN 'participant_confirmed'
      ELSE 'participant_unconfirmed'
    END,
    'room_participant',
    v_target.id,
    jsonb_build_object(
      'managed', true,
      'target_participant_id', v_target.id,
      'target_name', v_target.display_name
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.update_managed_participant_confirmation(UUID, UUID, public.confirmation_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_managed_participant_confirmation(UUID, UUID, public.confirmation_status) TO authenticated;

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

  SELECT r.status
    INTO v_room_status
    FROM public.rooms r
   WHERE r.id = p_room_id
     FOR SHARE;

  IF v_room_status IS NULL OR v_room_status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Room is immutable or not found'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT rp.id, rp.confirmation_status
    INTO v_rp
    FROM public.room_participants rp
   WHERE rp.room_id = p_room_id
     AND rp.guest_identity_id = v_session.guest_identity_id
     AND rp.participant_kind = 'guest'
     AND rp.status = 'active'
     FOR UPDATE;

  IF v_rp.id IS NULL THEN
    RAISE EXCEPTION 'Guest is not an active member of this room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_rp.confirmation_status = p_confirmation_status THEN
    RETURN true;
  END IF;

  UPDATE public.room_participants rp
     SET confirmation_status = p_confirmation_status,
         confirmed_at = CASE WHEN p_confirmation_status = 'confirmed' THEN v_now ELSE NULL END,
         confirmation_invalidated_at = CASE
           WHEN p_confirmation_status = 'confirmed' THEN NULL
           ELSE rp.confirmation_invalidated_at
         END
   WHERE rp.id = v_rp.id;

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
    CASE
      WHEN p_confirmation_status = 'confirmed' THEN 'participant_confirmed'
      ELSE 'participant_unconfirmed'
    END,
    'room_participant',
    v_rp.id,
    jsonb_build_object('target_participant_id', v_rp.id)
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.update_guest_own_confirmation(TEXT, UUID, public.confirmation_status)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_guest_own_confirmation(TEXT, UUID, public.confirmation_status)
  TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Security Guards Against Tampering & Immutable Snapshot Enforcement
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.forbid_snapshot_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Balance snapshots are immutable and cannot be updated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    -- Allow automatic cascading deletion ONLY when the parent room itself is purged
    IF EXISTS (SELECT 1 FROM public.rooms r WHERE r.id = OLD.room_id) THEN
      RAISE EXCEPTION 'Balance snapshots cannot be deleted while room exists'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.forbid_snapshot_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_room_balance_snapshots_immutable ON public.room_balance_snapshots;
CREATE TRIGGER trg_room_balance_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.room_balance_snapshots
  FOR EACH ROW EXECUTE FUNCTION private.forbid_snapshot_mutation();

DROP TRIGGER IF EXISTS trg_participant_balance_snapshots_immutable ON public.participant_balance_snapshots;
CREATE TRIGGER trg_participant_balance_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.participant_balance_snapshots
  FOR EACH ROW EXECUTE FUNCTION private.forbid_snapshot_mutation();

CREATE OR REPLACE FUNCTION private.guard_room_lifecycle_and_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF CURRENT_USER IN ('authenticated', 'anon') AND OLD.status = 'finalizada' THEN
      RAISE EXCEPTION 'Finalized room cannot be deleted by client'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'finalizada' THEN
      -- Only privileged retention workers updating warning timestamps may touch a finalized room
      IF CURRENT_USER NOT IN ('authenticated', 'anon')
         AND NEW.retention_warning_sent_at IS DISTINCT FROM OLD.retention_warning_sent_at
         AND NEW.status = OLD.status
         AND NEW.name = OLD.name
         AND NEW.currency = OLD.currency
         AND NEW.host_user_id = OLD.host_user_id
         AND NEW.finished_at IS NOT DISTINCT FROM OLD.finished_at
         AND NEW.locked_at IS NOT DISTINCT FROM OLD.locked_at THEN
        RETURN NEW;
      END IF;

      RAISE EXCEPTION 'Finalized room is immutable and cannot be reopened or modified'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF CURRENT_USER IN ('authenticated', 'anon') AND NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (
        OLD.status IN ('abierta', 'pendiente_revision')
        AND NEW.status IN ('abierta', 'pendiente_revision')
      ) THEN
        RAISE EXCEPTION 'Room status transitions to/from bloqueada or finalizada must use transactional RPCs'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_room_lifecycle_and_immutability() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_rooms_lifecycle_guard ON public.rooms;
CREATE TRIGGER trg_rooms_lifecycle_guard
  BEFORE UPDATE OR DELETE ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION private.guard_room_lifecycle_and_immutability();

CREATE OR REPLACE FUNCTION private.guard_room_participants_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_host BOOLEAN;
BEGIN
  IF CURRENT_USER NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NOT private.is_room_mutable(OLD.room_id) THEN
    RAISE EXCEPTION 'Room % is immutable and participants cannot be modified', OLD.room_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.room_id IS DISTINCT FROM OLD.room_id
     OR NEW.participant_kind IS DISTINCT FROM OLD.participant_kind
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.guest_identity_id IS DISTINCT FROM OLD.guest_identity_id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
     OR NEW.left_at IS DISTINCT FROM OLD.left_at
     OR NEW.left_handling_strategy IS DISTINCT FROM OLD.left_handling_strategy
     OR NEW.ticket_participation_scope IS DISTINCT FROM OLD.ticket_participation_scope
     OR NEW.ticket_scope_effective_from IS DISTINCT FROM OLD.ticket_scope_effective_from
     OR NEW.confirmation_invalidated_at IS DISTINCT FROM OLD.confirmation_invalidated_at THEN
    RAISE EXCEPTION 'Protected participant fields cannot be modified directly'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_is_host := private.is_room_host(OLD.room_id);

  IF OLD.id = private.current_participant_id(OLD.room_id) THEN
    IF NEW.confirmation_status IS DISTINCT FROM OLD.confirmation_status
       OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN
      RAISE EXCEPTION 'Use update_own_confirmation RPC to change confirmation status'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF NEW.display_name IS DISTINCT FROM OLD.display_name
       OR NEW.short_name IS DISTINCT FROM OLD.short_name
       OR NEW.color_token IS DISTINCT FROM OLD.color_token
       OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url THEN
      RAISE EXCEPTION 'Participants cannot alter profile snapshot columns via direct room_participants update'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;

  IF v_is_host THEN
    IF OLD.participant_kind <> 'managed' OR OLD.status <> 'active' THEN
      RAISE EXCEPTION 'Host can only directly edit active managed participants'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF NEW.confirmation_status IS DISTINCT FROM OLD.confirmation_status
       OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN
      RAISE EXCEPTION 'Use update_managed_participant_confirmation to change managed confirmation'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized participant update'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

REVOKE ALL ON FUNCTION private.guard_room_participants_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_room_participants_guard_update ON public.room_participants;
CREATE TRIGGER trg_room_participants_guard_update
  BEFORE UPDATE ON public.room_participants
  FOR EACH ROW EXECUTE FUNCTION private.guard_room_participants_update();

-- Broadcast participant confirmation & roster updates on private room channel
DROP TRIGGER IF EXISTS trg_broadcast_room_participants ON public.room_participants;
CREATE TRIGGER trg_broadcast_room_participants
  AFTER INSERT OR UPDATE OF confirmation_status, confirmation_invalidated_at, status, role, display_name, short_name, color_token OR DELETE ON public.room_participants
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_room_change();

CREATE OR REPLACE FUNCTION private.broadcast_room_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.host_user_id IS NOT DISTINCT FROM OLD.host_user_id THEN
    RETURN NULL;
  END IF;

  PERFORM realtime.broadcast_changes(
    'room:' || NEW.id::text || ':activity',
    TG_OP,
    TG_OP,
    TG_TABLE_NAME,
    TG_TABLE_SCHEMA,
    NEW,
    OLD,
    'ROW'
  );

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.broadcast_room_status_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_broadcast_room_status ON public.rooms;
CREATE TRIGGER trg_broadcast_room_status
  AFTER UPDATE OF status, host_user_id ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_room_status_change();

-- ----------------------------------------------------------------------------
-- 5. Hardened finalize_room() with Draft Guard & Self-Contained Snapshot JSON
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
  v_manual RECORD;
  v_ticket_row RECORD;
  v_explicit_qty NUMERIC;
  v_explicit_units BIGINT;
  v_total_units BIGINT;
  v_explicit_pool BIGINT;
  v_leftover_pool BIGINT;
  v_ids UUID[];
  v_weights NUMERIC[];
  v_alloc RECORD;
  v_concept_amount BIGINT;
  v_base_subtotal BIGINT;
  v_scaled_pct BIGINT;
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
  v_bal JSONB := '{}'::jsonb;
  v_ticket_item_bal JSONB := '{}'::jsonb;
  v_global_discount_bal JSONB := '{}'::jsonb;
  v_part_items JSONB := '{}'::jsonb;
  v_part_concepts JSONB := '{}'::jsonb;
  v_part_manual JSONB := '{}'::jsonb;
  v_item_part_allocs JSONB;
  v_item_alloc_list JSONB;
  v_tickets_snapshot JSONB := '[]'::jsonb;
  v_concepts_snapshot JSONB := '[]'::jsonb;
  v_manual_snapshot JSONB := '[]'::jsonb;
  v_concept_alloc_list JSONB;
  v_manual_alloc_list JSONB;
  v_pid TEXT;
  v_tid TEXT;
  v_entry JSONB;
  v_tentry JSONB;
  v_ip_entry JSONB;
  v_use_net_weights BOOLEAN := false;
BEGIN
  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can finalize room' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_room FROM public.rooms r WHERE r.id = p_room_id FOR UPDATE;
  IF v_room.id IS NULL THEN
    RAISE EXCEPTION 'Room not found' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_room.status = 'finalizada' THEN
    RAISE EXCEPTION 'Room is already finalized' USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.room_identity_conflicts ric
     WHERE ric.room_id = p_room_id AND ric.status = 'pending_host_review'
  ) THEN
    RAISE EXCEPTION 'Resolve pending identity conflicts before finalizing room' USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.tickets t WHERE t.room_id = p_room_id AND t.status IN ('draft', 'ocr_processing')
  ) THEN
    RAISE EXCEPTION 'Publish or delete draft/processing tickets before finalizing' USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);

  FOR v_rp IN SELECT rp.id FROM public.room_participants rp WHERE rp.room_id = p_room_id
  LOOP
    v_pid := v_rp.id::text;
    v_bal := jsonb_set(
      v_bal,
      ARRAY[v_pid],
      '{"explicit":0,"leftover":0,"manual":0,"taxes":0,"tips":0,"others":0,"discounts":0,"adj":0}'::jsonb
    );
    v_part_items := jsonb_set(v_part_items, ARRAY[v_pid], '[]'::jsonb);
    v_part_concepts := jsonb_set(v_part_concepts, ARRAY[v_pid], '[]'::jsonb);
    v_part_manual := jsonb_set(v_part_manual, ARRAY[v_pid], '[]'::jsonb);
  END LOOP;

  -- Freeze ticket headers first
  FOR v_ticket_row IN
    SELECT t.id, t.title, t.merchant_name, t.status, t.prices_include_vat, t.declared_total_cents, t.items_subtotal_cents
      FROM public.tickets t
     WHERE t.room_id = p_room_id
     ORDER BY t.created_at ASC, t.id ASC
  LOOP
    v_tickets_snapshot := v_tickets_snapshot || jsonb_build_array(
      jsonb_build_object(
        'ticket_id', v_ticket_row.id,
        'title', v_ticket_row.title,
        'merchant_name', v_ticket_row.merchant_name,
        'status', v_ticket_row.status,
        'prices_include_vat', v_ticket_row.prices_include_vat,
        'declared_total_cents', v_ticket_row.declared_total_cents,
        'items_subtotal_cents', v_ticket_row.items_subtotal_cents
      )
    );
  END LOOP;

  -- 1. Ticket items: explicit consumptions + automatic leftover distribution
  FOR v_item IN
    SELECT ti.id, ti.ticket_id, ti.name, ti.quantity, ti.unit_price_cents, ti.total_price_cents, ti.unit_of_measure, ti.promo_label,
           t.title AS ticket_title
      FROM public.ticket_items ti
      JOIN public.tickets t ON t.id = ti.ticket_id
     WHERE ti.room_id = p_room_id
       AND t.status IN ('active', 'ready', 'locked')
     ORDER BY ti.ticket_id, ti.display_order ASC, ti.id ASC
  LOOP
    v_items_total := v_items_total + v_item.total_price_cents;
    v_tid := v_item.ticket_id::text;
    IF NOT (v_ticket_item_bal ? v_tid) THEN
      v_ticket_item_bal := jsonb_set(v_ticket_item_bal, ARRAY[v_tid], '{}'::jsonb);
    END IF;

    v_item_part_allocs := '{}'::jsonb;

    SELECT COALESCE(SUM(ic.quantity), 0) INTO v_explicit_qty
      FROM public.item_consumptions ic WHERE ic.ticket_item_id = v_item.id;

    v_total_units := round(v_item.quantity * 10000)::bigint;
    v_explicit_units := round(v_explicit_qty * 10000)::bigint;

    IF v_explicit_units > 0 THEN
      IF v_explicit_units = v_total_units THEN
        v_explicit_pool := v_item.total_price_cents;
      ELSE
        v_explicit_pool := div((v_item.total_price_cents::numeric * v_explicit_units) + div(v_total_units, 2), v_total_units)::bigint;
      END IF;
      IF v_explicit_pool > v_item.total_price_cents THEN
        v_explicit_pool := v_item.total_price_cents;
      END IF;

      SELECT array_agg(ic.participant_id ORDER BY ic.participant_id::text),
             array_agg(round(ic.quantity * 10000)::numeric ORDER BY ic.participant_id::text)
        INTO v_ids, v_weights
        FROM public.item_consumptions ic WHERE ic.ticket_item_id = v_item.id;

      FOR v_alloc IN SELECT * FROM private.allocate_cents_hamilton(v_explicit_pool, v_weights, v_ids)
      LOOP
        v_pid := v_alloc.participant_id::text;
        v_entry := v_bal -> v_pid;
        v_entry := jsonb_set(v_entry, '{explicit}', to_jsonb((v_entry->>'explicit')::bigint + v_alloc.allocated_cents));
        v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
        v_bal := jsonb_set(v_bal, ARRAY[v_pid], v_entry);

        v_tentry := v_ticket_item_bal -> v_tid;
        v_tentry := jsonb_set(
          v_tentry,
          ARRAY[v_pid],
          to_jsonb(COALESCE((v_tentry ->> v_pid)::bigint, 0) + v_alloc.allocated_cents)
        );
        v_ticket_item_bal := jsonb_set(v_ticket_item_bal, ARRAY[v_tid], v_tentry);

        v_item_part_allocs := jsonb_set(
          v_item_part_allocs,
          ARRAY[v_pid],
          jsonb_build_object(
            'explicit_cents', v_alloc.allocated_cents,
            'leftover_cents', 0,
            'explicit_quantity', (
              SELECT ic.quantity
                FROM public.item_consumptions ic
               WHERE ic.ticket_item_id = v_item.id AND ic.participant_id = v_alloc.participant_id
               LIMIT 1
            )
          )
        );
      END LOOP;
    ELSE
      v_explicit_pool := 0;
    END IF;

    v_leftover_pool := v_item.total_price_cents - v_explicit_pool;
    IF v_leftover_pool > 0 THEN
      SELECT array_agg(rp.id ORDER BY rp.id::text), array_agg(1::numeric ORDER BY rp.id::text)
        INTO v_ids, v_weights
        FROM public.ticket_participants tp
        JOIN public.room_participants rp ON rp.id = tp.participant_id
       WHERE tp.ticket_id = v_item.ticket_id AND tp.is_eligible = true AND rp.status = 'active';

      IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
        RAISE EXCEPTION 'Ticket % has leftover amount with 0 active eligible participants', v_item.ticket_id
          USING ERRCODE = 'check_violation';
      END IF;

      FOR v_alloc IN SELECT * FROM private.allocate_cents_hamilton(v_leftover_pool, v_weights, v_ids)
      LOOP
        v_pid := v_alloc.participant_id::text;
        v_entry := v_bal -> v_pid;
        v_entry := jsonb_set(v_entry, '{leftover}', to_jsonb((v_entry->>'leftover')::bigint + v_alloc.allocated_cents));
        v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
        v_bal := jsonb_set(v_bal, ARRAY[v_pid], v_entry);

        v_tentry := v_ticket_item_bal -> v_tid;
        v_tentry := jsonb_set(
          v_tentry,
          ARRAY[v_pid],
          to_jsonb(COALESCE((v_tentry ->> v_pid)::bigint, 0) + v_alloc.allocated_cents)
        );
        v_ticket_item_bal := jsonb_set(v_ticket_item_bal, ARRAY[v_tid], v_tentry);

        v_ip_entry := COALESCE(
          v_item_part_allocs -> v_pid,
          '{"explicit_cents":0,"leftover_cents":0,"explicit_quantity":0}'::jsonb
        );
        v_ip_entry := jsonb_set(
          v_ip_entry,
          '{leftover_cents}',
          to_jsonb(COALESCE((v_ip_entry->>'leftover_cents')::bigint, 0) + v_alloc.allocated_cents)
        );
        v_item_part_allocs := jsonb_set(v_item_part_allocs, ARRAY[v_pid], v_ip_entry);
      END LOOP;
    END IF;

    -- Append item line details per affected participant
    FOR v_pid, v_ip_entry IN SELECT key, value FROM jsonb_each(v_item_part_allocs)
    LOOP
      v_part_items := jsonb_set(
        v_part_items,
        ARRAY[v_pid],
        (v_part_items -> v_pid) || jsonb_build_array(
          jsonb_build_object(
            'item_id', v_item.id,
            'ticket_id', v_item.ticket_id,
            'ticket_title', v_item.ticket_title,
            'item_name', v_item.name,
            'item_quantity', v_item.quantity,
            'item_total_price_cents', v_item.total_price_cents,
            'explicit_quantity', COALESCE((v_ip_entry->>'explicit_quantity')::numeric, 0),
            'explicit_cents', COALESCE((v_ip_entry->>'explicit_cents')::bigint, 0),
            'leftover_cents', COALESCE((v_ip_entry->>'leftover_cents')::bigint, 0),
            'total_cents', COALESCE((v_ip_entry->>'explicit_cents')::bigint, 0) + COALESCE((v_ip_entry->>'leftover_cents')::bigint, 0)
          )
        )
      );
    END LOOP;
  END LOOP;

  -- 2. Manual expenses
  FOR v_manual IN
    SELECT me.id, me.ticket_id, me.concept, me.amount_cents
      FROM public.manual_expenses me
     WHERE me.room_id = p_room_id
     ORDER BY me.created_at ASC, me.id ASC
  LOOP
    v_manual_total := v_manual_total + v_manual.amount_cents;
    v_manual_alloc_list := '[]'::jsonb;

    FOR v_alloc IN
      SELECT mea.participant_id, mea.amount_cents
        FROM public.manual_expense_allocations mea
       WHERE mea.manual_expense_id = v_manual.id
       ORDER BY mea.participant_id
    LOOP
      v_pid := v_alloc.participant_id::text;
      v_entry := v_bal -> v_pid;
      v_entry := jsonb_set(v_entry, '{manual}', to_jsonb((v_entry->>'manual')::bigint + v_alloc.amount_cents));
      v_bal := jsonb_set(v_bal, ARRAY[v_pid], v_entry);

      v_part_manual := jsonb_set(
        v_part_manual,
        ARRAY[v_pid],
        (v_part_manual -> v_pid) || jsonb_build_array(
          jsonb_build_object(
            'expense_id', v_manual.id,
            'ticket_id', v_manual.ticket_id,
            'concept', v_manual.concept,
            'amount_cents', v_alloc.amount_cents
          )
        )
      );

      v_manual_alloc_list := v_manual_alloc_list || jsonb_build_array(
        jsonb_build_object('participant_id', v_alloc.participant_id, 'amount_cents', v_alloc.amount_cents)
      );
    END LOOP;

    v_manual_snapshot := v_manual_snapshot || jsonb_build_array(
      jsonb_build_object(
        'expense_id', v_manual.id,
        'ticket_id', v_manual.ticket_id,
        'concept', v_manual.concept,
        'amount_cents', v_manual.amount_cents,
        'allocations', v_manual_alloc_list
      )
    );
  END LOOP;

  -- 3. Additional concepts:
  --    Pass A: ticket-scoped concepts (independent_items_subtotal per ticket)
  --    Pass B: global discounts (recorded in v_global_discount_cents & v_global_discount_bal)
  --    Pass C: global non-discount concepts (`tax`, `tip`, `other`) using `discount_then_tip`
  FOR v_concept IN
    SELECT ac.*, t.prices_include_vat AS ticket_prices_include_vat
      FROM public.additional_concepts ac
      LEFT JOIN public.tickets t ON t.id = ac.ticket_id
     WHERE ac.room_id = p_room_id
       AND (ac.ticket_id IS NULL OR t.status IN ('active', 'ready', 'locked'))
     ORDER BY
       (ac.ticket_id IS NULL) ASC,
       (ac.concept_type = 'discount') DESC,
       ac.created_at ASC,
       ac.id ASC
  LOOP
    IF v_concept.ticket_id IS NOT NULL THEN
      SELECT COALESCE(SUM(ti.total_price_cents), 0) INTO v_base_subtotal
        FROM public.ticket_items ti WHERE ti.ticket_id = v_concept.ticket_id;
    ELSE
      v_base_subtotal := v_items_total;
      IF v_concept.concept_type <> 'discount' AND v_global_discount_cents > 0 THEN
        v_base_subtotal := GREATEST(0, v_items_total - v_global_discount_cents);
      END IF;
    END IF;

    IF v_concept.input_mode = 'percentage' THEN
      v_scaled_pct := round(v_concept.percentage_value * 10000)::bigint;
      v_concept_amount := div((v_base_subtotal::numeric * v_scaled_pct) + 500000, 1000000)::bigint;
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

    v_concept_alloc_list := '[]'::jsonb;

    IF v_concept_amount > 0 THEN
      IF v_concept.distribution_method = 'manual' THEN
        FOR v_alloc IN
          SELECT aca.participant_id, aca.final_allocated_cents AS allocated_cents, aca.cent_adjustment_cents AS adjustment_cents
            FROM public.additional_concept_allocations aca WHERE aca.additional_concept_id = v_concept.id
        LOOP
          v_pid := v_alloc.participant_id::text;
          v_entry := v_bal -> v_pid;
          IF v_concept.concept_type = 'tax' THEN
            v_entry := jsonb_set(v_entry, '{taxes}', to_jsonb((v_entry->>'taxes')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'tip' THEN
            v_entry := jsonb_set(v_entry, '{tips}', to_jsonb((v_entry->>'tips')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'other' THEN
            v_entry := jsonb_set(v_entry, '{others}', to_jsonb((v_entry->>'others')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'discount' THEN
            v_entry := jsonb_set(v_entry, '{discounts}', to_jsonb((v_entry->>'discounts')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer - v_alloc.adjustment_cents));
            IF v_concept.ticket_id IS NULL THEN
              v_global_discount_bal := jsonb_set(
                v_global_discount_bal,
                ARRAY[v_pid],
                to_jsonb(COALESCE((v_global_discount_bal ->> v_pid)::bigint, 0) + v_alloc.allocated_cents)
              );
            END IF;
          END IF;
          v_bal := jsonb_set(v_bal, ARRAY[v_pid], v_entry);

          IF v_alloc.allocated_cents > 0 THEN
            v_part_concepts := jsonb_set(
              v_part_concepts,
              ARRAY[v_pid],
              (v_part_concepts -> v_pid) || jsonb_build_array(
                jsonb_build_object(
                  'concept_id', v_concept.id,
                  'ticket_id', v_concept.ticket_id,
                  'label', v_concept.label,
                  'concept_type', v_concept.concept_type,
                  'distribution_method', v_concept.distribution_method,
                  'is_vat', (v_concept.ticket_id IS NOT NULL AND v_concept.concept_type = 'tax' AND COALESCE(v_concept.ticket_prices_include_vat, true) = false AND (v_concept.label ~* '^iva\M' OR v_concept.input_mode = 'percentage')),
                  'amount_cents', v_alloc.allocated_cents
                )
              )
            );
            v_concept_alloc_list := v_concept_alloc_list || jsonb_build_array(
              jsonb_build_object('participant_id', v_alloc.participant_id, 'amount_cents', v_alloc.allocated_cents)
            );
          END IF;
        END LOOP;
      ELSIF v_concept.distribution_method = 'equal' THEN
        IF v_concept.ticket_id IS NOT NULL THEN
          SELECT array_agg(rp.id ORDER BY rp.id::text),
                 array_agg(1::numeric ORDER BY rp.id::text)
            INTO v_ids, v_weights
            FROM public.room_participants rp
            JOIN public.ticket_participants tp ON tp.participant_id = rp.id AND tp.ticket_id = v_concept.ticket_id
           WHERE rp.room_id = p_room_id AND rp.status = 'active' AND tp.is_eligible = true;
        ELSE
          SELECT array_agg(rp.id ORDER BY rp.id::text),
                 array_agg(1::numeric ORDER BY rp.id::text)
            INTO v_ids, v_weights
            FROM public.room_participants rp
           WHERE rp.room_id = p_room_id AND rp.status = 'active';
        END IF;

        IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
          RAISE EXCEPTION 'No active eligible participants for equal concept %', v_concept.id
            USING ERRCODE = 'check_violation';
        END IF;

        FOR v_alloc IN SELECT * FROM private.allocate_cents_hamilton(v_concept_amount, v_weights, v_ids)
        LOOP
          v_pid := v_alloc.participant_id::text;
          v_entry := v_bal -> v_pid;
          IF v_concept.concept_type = 'tax' THEN
            v_entry := jsonb_set(v_entry, '{taxes}', to_jsonb((v_entry->>'taxes')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'tip' THEN
            v_entry := jsonb_set(v_entry, '{tips}', to_jsonb((v_entry->>'tips')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'other' THEN
            v_entry := jsonb_set(v_entry, '{others}', to_jsonb((v_entry->>'others')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'discount' THEN
            v_entry := jsonb_set(v_entry, '{discounts}', to_jsonb((v_entry->>'discounts')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer - v_alloc.adjustment_cents));
            IF v_concept.ticket_id IS NULL THEN
              v_global_discount_bal := jsonb_set(
                v_global_discount_bal,
                ARRAY[v_pid],
                to_jsonb(COALESCE((v_global_discount_bal ->> v_pid)::bigint, 0) + v_alloc.allocated_cents)
              );
            END IF;
          END IF;
          v_bal := jsonb_set(v_bal, ARRAY[v_pid], v_entry);

          IF v_alloc.allocated_cents > 0 THEN
            v_part_concepts := jsonb_set(
              v_part_concepts,
              ARRAY[v_pid],
              (v_part_concepts -> v_pid) || jsonb_build_array(
                jsonb_build_object(
                  'concept_id', v_concept.id,
                  'ticket_id', v_concept.ticket_id,
                  'label', v_concept.label,
                  'concept_type', v_concept.concept_type,
                  'distribution_method', v_concept.distribution_method,
                  'is_vat', (v_concept.ticket_id IS NOT NULL AND v_concept.concept_type = 'tax' AND COALESCE(v_concept.ticket_prices_include_vat, true) = false AND (v_concept.label ~* '^iva\M' OR v_concept.input_mode = 'percentage')),
                  'amount_cents', v_alloc.allocated_cents
                )
              )
            );
            v_concept_alloc_list := v_concept_alloc_list || jsonb_build_array(
              jsonb_build_object('participant_id', v_alloc.participant_id, 'amount_cents', v_alloc.allocated_cents)
            );
          END IF;
        END LOOP;
      ELSE
        -- Proportional distribution
        IF v_concept.ticket_id IS NOT NULL THEN
          v_tid := v_concept.ticket_id::text;
          SELECT array_agg(rp.id ORDER BY rp.id::text),
                 array_agg(COALESCE(((v_ticket_item_bal -> v_tid) ->> rp.id::text)::bigint, 0)::numeric ORDER BY rp.id::text)
            INTO v_ids, v_weights
            FROM public.room_participants rp
           WHERE rp.room_id = p_room_id
             AND COALESCE(((v_ticket_item_bal -> v_tid) ->> rp.id::text)::bigint, 0) > 0;
        ELSE
          v_use_net_weights := false;
          IF v_concept.concept_type <> 'discount' AND v_global_discount_cents > 0 THEN
            SELECT EXISTS (
              SELECT 1
                FROM public.room_participants rp
               WHERE rp.room_id = p_room_id
                 AND GREATEST(
                   0,
                   ((v_bal -> rp.id::text ->> 'explicit')::bigint + (v_bal -> rp.id::text ->> 'leftover')::bigint)
                   - COALESCE((v_global_discount_bal ->> rp.id::text)::bigint, 0)
                 ) > 0
            ) INTO v_use_net_weights;
          END IF;

          IF v_use_net_weights THEN
            SELECT array_agg(rp.id ORDER BY rp.id::text),
                   array_agg(
                     GREATEST(
                       0,
                       ((v_bal -> rp.id::text ->> 'explicit')::bigint + (v_bal -> rp.id::text ->> 'leftover')::bigint)
                       - COALESCE((v_global_discount_bal ->> rp.id::text)::bigint, 0)
                     )::numeric ORDER BY rp.id::text
                   )
              INTO v_ids, v_weights
              FROM public.room_participants rp
             WHERE rp.room_id = p_room_id
               AND GREATEST(
                 0,
                 ((v_bal -> rp.id::text ->> 'explicit')::bigint + (v_bal -> rp.id::text ->> 'leftover')::bigint)
                 - COALESCE((v_global_discount_bal ->> rp.id::text)::bigint, 0)
               ) > 0;
          ELSE
            SELECT array_agg(rp.id ORDER BY rp.id::text),
                   array_agg(((v_bal -> rp.id::text ->> 'explicit')::bigint + (v_bal -> rp.id::text ->> 'leftover')::bigint)::numeric ORDER BY rp.id::text)
              INTO v_ids, v_weights
              FROM public.room_participants rp
             WHERE rp.room_id = p_room_id
               AND ((v_bal -> rp.id::text ->> 'explicit')::bigint + (v_bal -> rp.id::text ->> 'leftover')::bigint) > 0;
          END IF;
        END IF;

        IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
          RAISE EXCEPTION 'No participants with positive consumption weight for proportional concept %', v_concept.id
            USING ERRCODE = 'check_violation';
        END IF;

        FOR v_alloc IN SELECT * FROM private.allocate_cents_hamilton(v_concept_amount, v_weights, v_ids)
        LOOP
          v_pid := v_alloc.participant_id::text;
          v_entry := v_bal -> v_pid;
          IF v_concept.concept_type = 'tax' THEN
            v_entry := jsonb_set(v_entry, '{taxes}', to_jsonb((v_entry->>'taxes')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'tip' THEN
            v_entry := jsonb_set(v_entry, '{tips}', to_jsonb((v_entry->>'tips')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'other' THEN
            v_entry := jsonb_set(v_entry, '{others}', to_jsonb((v_entry->>'others')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer + v_alloc.adjustment_cents));
          ELSIF v_concept.concept_type = 'discount' THEN
            v_entry := jsonb_set(v_entry, '{discounts}', to_jsonb((v_entry->>'discounts')::bigint + v_alloc.allocated_cents));
            v_entry := jsonb_set(v_entry, '{adj}', to_jsonb((v_entry->>'adj')::integer - v_alloc.adjustment_cents));
            IF v_concept.ticket_id IS NULL THEN
              v_global_discount_bal := jsonb_set(
                v_global_discount_bal,
                ARRAY[v_pid],
                to_jsonb(COALESCE((v_global_discount_bal ->> v_pid)::bigint, 0) + v_alloc.allocated_cents)
              );
            END IF;
          END IF;
          v_bal := jsonb_set(v_bal, ARRAY[v_pid], v_entry);

          IF v_alloc.allocated_cents > 0 THEN
            v_part_concepts := jsonb_set(
              v_part_concepts,
              ARRAY[v_pid],
              (v_part_concepts -> v_pid) || jsonb_build_array(
                jsonb_build_object(
                  'concept_id', v_concept.id,
                  'ticket_id', v_concept.ticket_id,
                  'label', v_concept.label,
                  'concept_type', v_concept.concept_type,
                  'distribution_method', v_concept.distribution_method,
                  'is_vat', (v_concept.ticket_id IS NOT NULL AND v_concept.concept_type = 'tax' AND COALESCE(v_concept.ticket_prices_include_vat, true) = false AND (v_concept.label ~* '^iva\M' OR v_concept.input_mode = 'percentage')),
                  'amount_cents', v_alloc.allocated_cents
                )
              )
            );
            v_concept_alloc_list := v_concept_alloc_list || jsonb_build_array(
              jsonb_build_object('participant_id', v_alloc.participant_id, 'amount_cents', v_alloc.allocated_cents)
            );
          END IF;
        END LOOP;
      END IF;
    END IF;

    v_concepts_snapshot := v_concepts_snapshot || jsonb_build_array(
      jsonb_build_object(
        'concept_id', v_concept.id,
        'ticket_id', v_concept.ticket_id,
        'label', v_concept.label,
        'concept_type', v_concept.concept_type,
        'input_mode', v_concept.input_mode,
        'percentage_value', v_concept.percentage_value,
        'amount_cents', v_concept_amount,
        'distribution_method', v_concept.distribution_method,
        'is_vat', (v_concept.ticket_id IS NOT NULL AND v_concept.concept_type = 'tax' AND COALESCE(v_concept.ticket_prices_include_vat, true) = false AND (v_concept.label ~* '^iva\M' OR v_concept.input_mode = 'percentage')),
        'allocations', v_concept_alloc_list
      )
    );
  END LOOP;

  v_grand_total := GREATEST(0, v_items_total + v_manual_total + v_taxes_total + v_tips_total + v_others_total - v_discounts_total);

  INSERT INTO public.room_balance_snapshots (
    room_id, finalized_by_participant_id, currency, room_grand_total_cents,
    items_total_cents, manual_expenses_total_cents, taxes_total_cents,
    tips_total_cents, others_total_cents, discounts_total_cents, snapshot_details
  )
  VALUES (
    p_room_id, v_host_rp_id, v_room.currency, v_grand_total,
    v_items_total, v_manual_total, v_taxes_total, v_tips_total, v_others_total, v_discounts_total,
    jsonb_build_object(
      'tickets', v_tickets_snapshot,
      'concepts', v_concepts_snapshot,
      'manual_expenses', v_manual_snapshot
    )
  )
  RETURNING id INTO v_snapshot_id;

  FOR v_rp IN SELECT rp.id, rp.display_name, rp.color_token FROM public.room_participants rp WHERE rp.room_id = p_room_id
  LOOP
    v_pid := v_rp.id::text;
    v_entry := v_bal -> v_pid;
    v_entry := v_entry || jsonb_build_object(
      'items', COALESCE(v_part_items -> v_pid, '[]'::jsonb),
      'concepts', COALESCE(v_part_concepts -> v_pid, '[]'::jsonb),
      'manual_expenses', COALESCE(v_part_manual -> v_pid, '[]'::jsonb)
    );

    INSERT INTO public.participant_balance_snapshots (
      snapshot_id, room_id, participant_id, participant_name_snapshot, participant_color_snapshot,
      explicit_items_cents, leftover_items_cents, manual_expenses_cents,
      taxes_cents, tips_cents, others_cents, discounts_cents,
      cent_adjustment_cents, total_due_cents, breakdown_payload
    )
    VALUES (
      v_snapshot_id, p_room_id, v_rp.id, v_rp.display_name, v_rp.color_token,
      (v_entry->>'explicit')::bigint,
      (v_entry->>'leftover')::bigint,
      (v_entry->>'manual')::bigint,
      (v_entry->>'taxes')::bigint,
      (v_entry->>'tips')::bigint,
      (v_entry->>'others')::bigint,
      (v_entry->>'discounts')::bigint,
      (v_entry->>'adj')::integer,
      GREATEST(0,
        (v_entry->>'explicit')::bigint + (v_entry->>'leftover')::bigint + (v_entry->>'manual')::bigint
        + (v_entry->>'taxes')::bigint + (v_entry->>'tips')::bigint + (v_entry->>'others')::bigint
        - (v_entry->>'discounts')::bigint
      ),
      v_entry
    );
  END LOOP;

  UPDATE public.rooms
     SET status = 'finalizada', locked_at = COALESCE(locked_at, v_now), finished_at = v_now, last_activity_at = v_now
   WHERE id = p_room_id;

  SELECT COUNT(*) INTO v_ticket_count FROM public.tickets t WHERE t.room_id = p_room_id;

  FOR v_rp IN
    SELECT rp.user_id, pbs.total_due_cents
      FROM public.room_participants rp
      JOIN public.participant_balance_snapshots pbs ON pbs.participant_id = rp.id AND pbs.snapshot_id = v_snapshot_id
     WHERE rp.room_id = p_room_id AND rp.participant_kind = 'registered' AND rp.user_id IS NOT NULL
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

  INSERT INTO public.room_events (room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload)
  VALUES (p_room_id, v_host_rp_id, 'user', 'room_finalized', 'room_balance_snapshot', v_snapshot_id,
    jsonb_build_object('grand_total_cents', v_grand_total, 'currency', v_room.currency));

  RETURN v_snapshot_id;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_room(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_room(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Guest Detail & Guest Historical Snapshot Read RPCs
-- ----------------------------------------------------------------------------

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
        'confirmation_invalidated_at', rp.confirmation_invalidated_at,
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

CREATE OR REPLACE FUNCTION public.get_guest_room_balance_snapshot(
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
  v_snapshot RECORD;
  v_participants JSONB;
BEGIN
  SELECT *
    INTO v_session
    FROM private.verify_guest_session(p_session_token_hash)
   LIMIT 1;

  IF v_session.session_id IS NULL THEN
    RETURN NULL;
  END IF;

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

  SELECT rbs.*
    INTO v_snapshot
    FROM public.room_balance_snapshots rbs
    JOIN public.rooms r ON r.id = rbs.room_id
   WHERE rbs.room_id = p_room_id
     AND r.status = 'finalizada'
   LIMIT 1;

  IF v_snapshot.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pbs.id,
        'snapshot_id', pbs.snapshot_id,
        'room_id', pbs.room_id,
        'participant_id', pbs.participant_id,
        'participant_name_snapshot', pbs.participant_name_snapshot,
        'participant_color_snapshot', pbs.participant_color_snapshot,
        'participant_kind', rp.participant_kind,
        'participant_role', rp.role,
        'participant_status', rp.status,
        'explicit_items_cents', pbs.explicit_items_cents,
        'leftover_items_cents', pbs.leftover_items_cents,
        'manual_expenses_cents', pbs.manual_expenses_cents,
        'taxes_cents', pbs.taxes_cents,
        'tips_cents', pbs.tips_cents,
        'others_cents', pbs.others_cents,
        'discounts_cents', pbs.discounts_cents,
        'cent_adjustment_cents', pbs.cent_adjustment_cents,
        'total_due_cents', pbs.total_due_cents,
        'breakdown_payload', pbs.breakdown_payload,
        'created_at', pbs.created_at
      )
      ORDER BY pbs.total_due_cents DESC, pbs.participant_name_snapshot ASC
    ),
    '[]'::jsonb
  )
    INTO v_participants
    FROM public.participant_balance_snapshots pbs
    JOIN public.room_participants rp ON rp.id = pbs.participant_id
   WHERE pbs.snapshot_id = v_snapshot.id;

  RETURN jsonb_build_object(
    'snapshot', to_jsonb(v_snapshot),
    'participant_snapshots', v_participants
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_room_balance_snapshot(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_guest_room_balance_snapshot(TEXT, UUID) TO service_role;
