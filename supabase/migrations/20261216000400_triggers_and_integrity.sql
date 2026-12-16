-- ============================================================================
-- TicketShare — Migration 004: Integrity Triggers, Mutability, Totals & Broadcast
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Sections 3, 5.1, 5.3)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Generic updated_at Trigger Function
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.set_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_user_statistics_updated_at
  BEFORE UPDATE ON public.user_statistics
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_user_currency_statistics_updated_at
  BEFORE UPDATE ON public.user_currency_statistics
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_rooms_updated_at
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_tickets_updated_at
  BEFORE UPDATE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_ticket_items_updated_at
  BEFORE UPDATE ON public.ticket_items
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_item_consumptions_updated_at
  BEFORE UPDATE ON public.item_consumptions
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_manual_expenses_updated_at
  BEFORE UPDATE ON public.manual_expenses
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_manual_expense_allocations_updated_at
  BEFORE UPDATE ON public.manual_expense_allocations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_additional_concepts_updated_at
  BEFORE UPDATE ON public.additional_concepts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER trg_additional_concept_allocations_updated_at
  BEFORE UPDATE ON public.additional_concept_allocations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Room Immutability Trigger (Rule 15: bloqueada & finalizada are immutable)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.assert_room_mutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_id UUID;
  v_status public.room_status;
BEGIN
  v_room_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.room_id ELSE NEW.room_id END;

  SELECT r.status
    INTO v_status
    FROM public.rooms r
   WHERE r.id = v_room_id;

  -- Allow cascading deletes when the parent room itself is being deleted
  IF TG_OP = 'DELETE' AND v_status IS NULL THEN
    RETURN OLD;
  END IF;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Room % does not exist', v_room_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_status IN ('bloqueada', 'finalizada') THEN
    RAISE EXCEPTION 'Room % is immutable in status %', v_room_id, v_status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_room_mutable() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_room_invitations_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.room_invitations
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_tickets_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_ticket_participants_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.ticket_participants
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_ticket_items_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.ticket_items
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_item_consumptions_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.item_consumptions
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_manual_expenses_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.manual_expenses
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_manual_expense_allocations_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.manual_expense_allocations
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_additional_concepts_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.additional_concepts
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

CREATE TRIGGER trg_additional_concept_allocations_mutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.additional_concept_allocations
  FOR EACH ROW EXECUTE FUNCTION private.assert_room_mutable();

-- ----------------------------------------------------------------------------
-- 3. Deferred Host Consistency Trigger (rooms.host_user_id <-> room_participants)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.check_room_host_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_id UUID;
  v_host_user_id UUID;
  v_active_host_count INTEGER;
  v_matching_host_count INTEGER;
BEGIN
  IF TG_TABLE_NAME = 'rooms' THEN
    v_room_id := COALESCE(NEW.id, OLD.id);
  ELSE
    v_room_id := COALESCE(NEW.room_id, OLD.room_id);
  END IF;

  SELECT r.host_user_id
    INTO v_host_user_id
    FROM public.rooms r
   WHERE r.id = v_room_id;

  -- If the room was deleted, no check needed
  IF v_host_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE rp.role = 'host' AND rp.status = 'active'),
    COUNT(*) FILTER (
      WHERE rp.role = 'host'
        AND rp.status = 'active'
        AND rp.participant_kind = 'registered'
        AND rp.user_id = v_host_user_id
    )
    INTO v_active_host_count, v_matching_host_count
    FROM public.room_participants rp
   WHERE rp.room_id = v_room_id;

  IF v_active_host_count <> 1 OR v_matching_host_count <> 1 THEN
    RAISE EXCEPTION 'Host consistency violation for room %: active_hosts=%, matching_hosts=%',
      v_room_id, v_active_host_count, v_matching_host_count
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.check_room_host_consistency() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER trg_rooms_host_consistency
  AFTER INSERT OR UPDATE OF host_user_id ON public.rooms
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.check_room_host_consistency();

CREATE CONSTRAINT TRIGGER trg_rp_host_consistency
  AFTER INSERT OR UPDATE OF role, status, user_id, participant_kind OR DELETE ON public.room_participants
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.check_room_host_consistency();

-- ----------------------------------------------------------------------------
-- 4. Deferred Exact Sum Triggers (Manual Expenses & Manual Concept Allocations)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.check_manual_expense_sum()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expense_id UUID;
  v_expected_cents BIGINT;
  v_allocated_cents BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'manual_expenses' THEN
    v_expense_id := COALESCE(NEW.id, OLD.id);
  ELSE
    v_expense_id := COALESCE(NEW.manual_expense_id, OLD.manual_expense_id);
  END IF;

  SELECT me.amount_cents
    INTO v_expected_cents
    FROM public.manual_expenses me
   WHERE me.id = v_expense_id;

  IF v_expected_cents IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(mea.amount_cents), 0)
    INTO v_allocated_cents
    FROM public.manual_expense_allocations mea
   WHERE mea.manual_expense_id = v_expense_id;

  IF v_allocated_cents <> v_expected_cents THEN
    RAISE EXCEPTION 'Manual expense % allocations sum (%) must equal amount_cents (%)',
      v_expense_id, v_allocated_cents, v_expected_cents
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.check_manual_expense_sum() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER trg_check_manual_expense_parent_sum
  AFTER INSERT OR UPDATE OF amount_cents ON public.manual_expenses
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.check_manual_expense_sum();

CREATE CONSTRAINT TRIGGER trg_check_manual_expense_sum
  AFTER INSERT OR UPDATE OR DELETE ON public.manual_expense_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.check_manual_expense_sum();

CREATE OR REPLACE FUNCTION private.check_additional_concept_manual_sum()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_concept_id UUID;
  v_method public.concept_distribution_method;
  v_expected_cents BIGINT;
  v_allocated_cents BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'additional_concepts' THEN
    v_concept_id := COALESCE(NEW.id, OLD.id);
  ELSE
    v_concept_id := COALESCE(NEW.additional_concept_id, OLD.additional_concept_id);
  END IF;

  SELECT ac.distribution_method, ac.amount_cents
    INTO v_method, v_expected_cents
    FROM public.additional_concepts ac
   WHERE ac.id = v_concept_id;

  IF v_method IS NULL OR v_method <> 'manual' THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(aca.final_allocated_cents), 0)
    INTO v_allocated_cents
    FROM public.additional_concept_allocations aca
   WHERE aca.additional_concept_id = v_concept_id;

  IF v_allocated_cents <> v_expected_cents THEN
    RAISE EXCEPTION 'Manual additional concept % allocations sum (%) must equal amount_cents (%)',
      v_concept_id, v_allocated_cents, v_expected_cents
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.check_additional_concept_manual_sum() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER trg_check_ac_manual_parent_sum
  AFTER INSERT OR UPDATE OF distribution_method, amount_cents ON public.additional_concepts
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.check_additional_concept_manual_sum();

CREATE CONSTRAINT TRIGGER trg_check_ac_manual_sum
  AFTER INSERT OR UPDATE OR DELETE ON public.additional_concept_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.check_additional_concept_manual_sum();

-- ----------------------------------------------------------------------------
-- 5. Item Consumption Over-Allocation Guard (Rule 6) & Ticket Subtotal Sync
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.check_item_consumption_over_allocation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item_qty NUMERIC(12, 4);
  v_other_sum NUMERIC(12, 4);
BEGIN
  -- Acquire row-level lock on ticket_items to serialize concurrent allocations
  SELECT ti.quantity
    INTO v_item_qty
    FROM public.ticket_items ti
   WHERE ti.id = NEW.ticket_item_id
     FOR UPDATE;

  IF v_item_qty IS NULL THEN
    RAISE EXCEPTION 'Ticket item % not found', NEW.ticket_item_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT COALESCE(SUM(ic.quantity), 0)
    INTO v_other_sum
    FROM public.item_consumptions ic
   WHERE ic.ticket_item_id = NEW.ticket_item_id
     AND ic.id <> NEW.id;

  IF (v_other_sum + NEW.quantity) > v_item_qty THEN
    RAISE EXCEPTION 'Over-allocation on ticket_item %: existing=% + requested=% > available=%',
      NEW.ticket_item_id, v_other_sum, NEW.quantity, v_item_qty
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.check_item_consumption_over_allocation() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_check_item_consumption_over_allocation
  BEFORE INSERT OR UPDATE OF quantity, ticket_item_id ON public.item_consumptions
  FOR EACH ROW EXECUTE FUNCTION private.check_item_consumption_over_allocation();

CREATE OR REPLACE FUNCTION private.sync_ticket_items_subtotal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket_id UUID;
BEGIN
  v_ticket_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.ticket_id ELSE NEW.ticket_id END;

  UPDATE public.tickets t
     SET items_subtotal_cents = COALESCE((
       SELECT SUM(ti.total_price_cents)
         FROM public.ticket_items ti
        WHERE ti.ticket_id = v_ticket_id
     ), 0)
   WHERE t.id = v_ticket_id;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_ticket_items_subtotal() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_sync_ticket_items_subtotal
  AFTER INSERT OR UPDATE OF total_price_cents OR DELETE ON public.ticket_items
  FOR EACH ROW EXECUTE FUNCTION private.sync_ticket_items_subtotal();

-- ----------------------------------------------------------------------------
-- 6. Auto-Populate Ticket Participants (Rule 8) & Photo Retention Queue (Rule 16)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.auto_populate_ticket_participants()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.ticket_participants (
    room_id,
    ticket_id,
    participant_id,
    is_eligible,
    inclusion_reason
  )
  SELECT
    NEW.room_id,
    NEW.id,
    rp.id,
    true,
    CASE
      WHEN rp.ticket_participation_scope = 'future_only'
       AND NEW.created_at >= rp.ticket_scope_effective_from
      THEN 'future_ticket_auto'
      ELSE 'initial_scope'
    END
  FROM public.room_participants rp
  WHERE rp.room_id = NEW.room_id
    AND rp.status = 'active'
  ON CONFLICT (ticket_id, participant_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.auto_populate_ticket_participants() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_tickets_auto_populate_participants
  AFTER INSERT ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.auto_populate_ticket_participants();

CREATE OR REPLACE FUNCTION private.set_ticket_photo_expiry()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.photo_storage_path IS NOT NULL
     AND NEW.photo_uploaded_at IS NOT NULL
     AND NEW.photo_deleted_at IS NULL
     AND NEW.photo_expires_at IS NULL THEN
    NEW.photo_expires_at := NEW.photo_uploaded_at + interval '30 days';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.set_ticket_photo_expiry() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_tickets_set_photo_expiry
  BEFORE INSERT OR UPDATE OF photo_storage_path, photo_uploaded_at, photo_deleted_at ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.set_ticket_photo_expiry();

CREATE OR REPLACE FUNCTION private.enqueue_ticket_photo_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.photo_storage_path IS NOT NULL AND OLD.photo_deleted_at IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      INSERT INTO public.storage_deletion_queue (bucket_id, object_path, reason)
      VALUES ('ticket-photos', OLD.photo_storage_path, 'ticket_deleted');
    ELSIF NEW.photo_storage_path IS DISTINCT FROM OLD.photo_storage_path AND NEW.photo_deleted_at IS NULL THEN
      INSERT INTO public.storage_deletion_queue (bucket_id, object_path, reason)
      VALUES ('ticket-photos', OLD.photo_storage_path, 'photo_replaced');
    END IF;
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION private.enqueue_ticket_photo_deletion() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_tickets_enqueue_photo_deletion
  AFTER UPDATE OF photo_storage_path OR DELETE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.enqueue_ticket_photo_deletion();

-- ----------------------------------------------------------------------------
-- 7. Room Activity Timestamp & Realtime Broadcast Triggers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.touch_room_last_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_id UUID;
BEGIN
  v_room_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.room_id ELSE NEW.room_id END;

  UPDATE public.rooms r
     SET last_activity_at = pg_catalog.now(),
         retention_warning_sent_at = NULL
   WHERE r.id = v_room_id
     AND r.status IN ('abierta', 'pendiente_revision');

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.touch_room_last_activity() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_tickets_touch_activity
  AFTER INSERT OR UPDATE OR DELETE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.touch_room_last_activity();

CREATE TRIGGER trg_ticket_items_touch_activity
  AFTER INSERT OR UPDATE OR DELETE ON public.ticket_items
  FOR EACH ROW EXECUTE FUNCTION private.touch_room_last_activity();

CREATE TRIGGER trg_item_consumptions_touch_activity
  AFTER INSERT OR UPDATE OR DELETE ON public.item_consumptions
  FOR EACH ROW EXECUTE FUNCTION private.touch_room_last_activity();

CREATE TRIGGER trg_manual_expenses_touch_activity
  AFTER INSERT OR UPDATE OR DELETE ON public.manual_expenses
  FOR EACH ROW EXECUTE FUNCTION private.touch_room_last_activity();

CREATE TRIGGER trg_additional_concepts_touch_activity
  AFTER INSERT OR UPDATE OR DELETE ON public.additional_concepts
  FOR EACH ROW EXECUTE FUNCTION private.touch_room_last_activity();

CREATE OR REPLACE FUNCTION private.broadcast_room_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_id UUID;
  v_topic TEXT;
BEGIN
  v_room_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.room_id ELSE NEW.room_id END;
  IF v_room_id IS NULL THEN
    RETURN NULL;
  END IF;

  v_topic := 'room:' || v_room_id::text || ':activity';
  PERFORM realtime.broadcast_changes(
    v_topic,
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

REVOKE ALL ON FUNCTION private.broadcast_room_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_broadcast_room_events
  AFTER INSERT ON public.room_events
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_room_change();

CREATE TRIGGER trg_broadcast_item_consumptions
  AFTER INSERT OR UPDATE OR DELETE ON public.item_consumptions
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_room_change();
