-- ============================================================================
-- TicketShare — Migration 013: Tickets Lifecycle, Publication, OCR Audit & Guest Consumptions
-- Phase 12: Ticket creation, photo upload RLS/publication isolation, OCR/AI audit,
--           host manual review/publication, item consumptions & guest RPCs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Visibility & Consumability Helpers (Host sees all; Participants see published only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.is_ticket_visible_to_caller(p_ticket_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_id UUID;
  v_status public.ticket_status;
BEGIN
  IF p_ticket_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT t.room_id, t.status
    INTO v_room_id, v_status
    FROM public.tickets t
   WHERE t.id = p_ticket_id;

  IF v_room_id IS NULL THEN
    RETURN false;
  END IF;

  IF private.is_room_host(v_room_id) THEN
    RETURN true;
  END IF;

  IF v_status NOT IN ('active', 'ready', 'locked') THEN
    RETURN false;
  END IF;

  RETURN private.is_ticket_eligible(p_ticket_id);
END;
$$;

CREATE OR REPLACE FUNCTION private.is_ticket_consumable(p_ticket_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_id UUID;
  v_status public.ticket_status;
BEGIN
  IF p_ticket_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT t.room_id, t.status
    INTO v_room_id, v_status
    FROM public.tickets t
   WHERE t.id = p_ticket_id;

  IF v_room_id IS NULL THEN
    RETURN false;
  END IF;

  RETURN v_status = 'active' AND private.is_room_mutable(v_room_id);
END;
$$;

REVOKE ALL ON FUNCTION private.is_ticket_visible_to_caller(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_ticket_consumable(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_ticket_visible_to_caller(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_ticket_consumable(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Harden RLS Policies on Tickets, Items, Revisions, Consumptions, Storage & Realtime
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS tickets_select_eligible ON public.tickets;
CREATE POLICY tickets_select_eligible
  ON public.tickets FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_visible_to_caller(id)));

DROP POLICY IF EXISTS ticket_participants_select_member ON public.ticket_participants;
CREATE POLICY ticket_participants_select_member
  ON public.ticket_participants FOR SELECT TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    OR (
      (SELECT private.is_room_member(room_id))
      AND EXISTS (
        SELECT 1
          FROM public.tickets t
         WHERE t.id = ticket_id
           AND t.room_id = ticket_participants.room_id
           AND t.status IN ('active', 'ready', 'locked')
      )
    )
  );

DROP POLICY IF EXISTS ticket_items_select_eligible ON public.ticket_items;
CREATE POLICY ticket_items_select_eligible
  ON public.ticket_items FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_visible_to_caller(ticket_id)));

DROP POLICY IF EXISTS ticket_revisions_select_eligible ON public.ticket_revisions;
CREATE POLICY ticket_revisions_select_eligible
  ON public.ticket_revisions FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_visible_to_caller(ticket_id)));

DROP POLICY IF EXISTS item_consumptions_select_eligible ON public.item_consumptions;
CREATE POLICY item_consumptions_select_eligible
  ON public.item_consumptions FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_visible_to_caller(ticket_id)));

DROP POLICY IF EXISTS item_consumptions_mutate_self_or_host ON public.item_consumptions;
CREATE POLICY item_consumptions_mutate_self_or_host
  ON public.item_consumptions FOR ALL TO authenticated
  USING (
    (SELECT private.is_ticket_consumable(ticket_id))
    AND (SELECT private.is_ticket_eligible(ticket_id))
    AND (
      participant_id = (SELECT private.current_participant_id(room_id))
      OR (SELECT private.is_room_host(room_id))
    )
  )
  WITH CHECK (
    (SELECT private.is_ticket_consumable(ticket_id))
    AND (SELECT private.is_ticket_eligible(ticket_id))
    AND (
      participant_id = (SELECT private.current_participant_id(room_id))
      OR (SELECT private.is_room_host(room_id))
    )
  );

DROP POLICY IF EXISTS additional_concepts_select_member ON public.additional_concepts;
CREATE POLICY additional_concepts_select_member
  ON public.additional_concepts FOR SELECT TO authenticated
  USING (
    (SELECT private.is_room_member(room_id))
    AND (ticket_id IS NULL OR (SELECT private.is_ticket_visible_to_caller(ticket_id)))
  );

DROP POLICY IF EXISTS additional_concept_allocations_select_member ON public.additional_concept_allocations;
CREATE POLICY additional_concept_allocations_select_member
  ON public.additional_concept_allocations FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.additional_concepts ac
       WHERE ac.id = additional_concept_id
         AND (SELECT private.is_room_member(ac.room_id))
         AND (ac.ticket_id IS NULL OR (SELECT private.is_ticket_visible_to_caller(ac.ticket_id)))
    )
  );

DROP POLICY IF EXISTS ticket_photos_select_eligible ON storage.objects;
CREATE POLICY ticket_photos_select_eligible
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'ticket-photos'
    AND (storage.foldername(name))[1] = 'rooms'
    AND (storage.foldername(name))[3] = 'tickets'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[4] ~* '^[0-9a-f-]{36}$'
    AND (SELECT private.is_ticket_visible_to_caller((storage.foldername(name))[4]::uuid))
    AND EXISTS (
      SELECT 1
        FROM public.tickets t
       WHERE t.id = (storage.foldername(name))[4]::uuid
         AND t.room_id = (storage.foldername(name))[2]::uuid
         AND t.photo_deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS realtime_broadcast_select_authorized ON realtime.messages;
CREATE POLICY realtime_broadcast_select_authorized
  ON realtime.messages FOR SELECT TO authenticated
  USING (
    extension = 'broadcast'
    AND (
      (
        (SELECT realtime.topic()) ~ '^room:[0-9a-f-]{36}:(activity|balances)$'
        AND (SELECT private.is_room_member(split_part((SELECT realtime.topic()), ':', 2)::uuid))
      )
      OR (
        (SELECT realtime.topic()) ~ '^room:[0-9a-f-]{36}:ticket:[0-9a-f-]{36}$'
        AND (SELECT private.is_ticket_visible_to_caller(split_part((SELECT realtime.topic()), ':', 4)::uuid))
      )
      OR (
        (SELECT realtime.topic()) ~ '^room:[0-9a-f-]{36}:host$'
        AND (SELECT private.is_room_host(split_part((SELECT realtime.topic()), ':', 2)::uuid))
      )
      OR (
        (SELECT realtime.topic()) ~ '^identity:[0-9a-f-]{36}:notifications$'
        AND (
          split_part((SELECT realtime.topic()), ':', 2)::uuid = (SELECT private.current_app_user_id())
          OR split_part((SELECT realtime.topic()), ':', 2)::uuid = (SELECT private.current_guest_identity_id())
        )
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Harden Existing RPCs with Ticket Status Checks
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
  v_ticket_status public.ticket_status;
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

  SELECT t.status
    INTO v_ticket_status
    FROM public.tickets t
   WHERE t.id = v_item.ticket_id
     FOR SHARE;

  IF v_ticket_status IS NULL OR v_ticket_status <> 'active' THEN
    RAISE EXCEPTION 'Ticket is not active for consumptions (status: %)', v_ticket_status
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
  v_ticket_status public.ticket_status;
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

  SELECT t.status
    INTO v_ticket_status
    FROM public.tickets t
   WHERE t.id = v_item.ticket_id
     FOR SHARE;

  IF v_ticket_status NOT IN ('draft', 'active', 'ready') THEN
    RAISE EXCEPTION 'Ticket is not editable in status %', v_ticket_status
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
-- 4. Ticket Audit Snapshot Helper & Host Transactional Ticket RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.build_ticket_audit_snapshot(p_ticket_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'title', t.title,
    'merchant_name', t.merchant_name,
    'status', t.status,
    'declared_total_cents', t.declared_total_cents,
    'items_subtotal_cents', t.items_subtotal_cents,
    'items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ti.id,
          'name', ti.name,
          'unit_price_cents', ti.unit_price_cents,
          'quantity', ti.quantity,
          'unit_of_measure', ti.unit_of_measure,
          'gross_total_cents', ti.gross_total_cents,
          'line_discount_cents', ti.line_discount_cents,
          'total_price_cents', ti.total_price_cents,
          'promo_label', ti.promo_label,
          'display_order', ti.display_order
        )
        ORDER BY ti.display_order, ti.id
      )
      FROM public.ticket_items ti
      WHERE ti.ticket_id = t.id
    ), '[]'::jsonb),
    'concepts', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ac.id,
          'concept_type', ac.concept_type,
          'label', ac.label,
          'input_mode', ac.input_mode,
          'percentage_value', ac.percentage_value,
          'amount_cents', ac.amount_cents,
          'distribution_method', ac.distribution_method
        )
        ORDER BY ac.created_at, ac.id
      )
      FROM public.additional_concepts ac
      WHERE ac.ticket_id = t.id
    ), '[]'::jsonb)
  )
  FROM public.tickets t
  WHERE t.id = p_ticket_id;
$$;

REVOKE ALL ON FUNCTION private.build_ticket_audit_snapshot(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_ticket(
  p_room_id UUID,
  p_title TEXT,
  p_status public.ticket_status DEFAULT 'draft',
  p_merchant_name TEXT DEFAULT NULL,
  p_declared_total_cents BIGINT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_host_rp_id UUID;
  v_clean_title TEXT;
  v_clean_merchant TEXT;
  v_ticket_id UUID;
  v_item JSONB;
  v_item_count INTEGER := 0;
  v_idx INTEGER := 0;
  v_name TEXT;
  v_note TEXT;
  v_unit_price_cents BIGINT;
  v_quantity NUMERIC(12, 4);
  v_unit_of_measure TEXT;
  v_gross_total_cents BIGINT;
  v_line_discount_cents BIGINT;
  v_total_price_cents BIGINT;
  v_promo_label TEXT;
  v_snapshot JSONB;
BEGIN
  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can create tickets'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(p_room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_status NOT IN ('draft', 'active') THEN
    RAISE EXCEPTION 'Initial ticket status must be draft or active'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_title := trim(COALESCE(p_title, ''));
  IF char_length(v_clean_title) < 1 OR char_length(v_clean_title) > 120 THEN
    RAISE EXCEPTION 'Ticket title must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_merchant := NULLIF(trim(COALESCE(p_merchant_name, '')), '');

  IF p_declared_total_cents IS NOT NULL AND p_declared_total_cents < 0 THEN
    RAISE EXCEPTION 'Declared total cannot be negative'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Items payload must be a JSON array'
      USING ERRCODE = 'check_violation';
  END IF;

  v_item_count := jsonb_array_length(p_items);
  IF p_status = 'active' AND v_item_count < 1 THEN
    RAISE EXCEPTION 'Published ticket must contain at least one item'
      USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);
  IF v_host_rp_id IS NULL THEN
    RAISE EXCEPTION 'Active host participant not found'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.tickets (
    room_id,
    created_by_participant_id,
    title,
    merchant_name,
    status,
    ocr_status,
    declared_total_cents
  )
  VALUES (
    p_room_id,
    v_host_rp_id,
    v_clean_title,
    v_clean_merchant,
    p_status,
    'none',
    p_declared_total_cents
  )
  RETURNING id INTO v_ticket_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_name := trim(COALESCE(v_item->>'name', ''));
    IF char_length(v_name) < 1 OR char_length(v_name) > 160 THEN
      RAISE EXCEPTION 'Item name must be between 1 and 160 characters'
        USING ERRCODE = 'check_violation';
    END IF;

    v_note := NULLIF(trim(COALESCE(v_item->>'note', '')), '');
    v_unit_price_cents := COALESCE((v_item->>'unitPriceCents')::bigint, 0);
    v_quantity := (v_item->>'quantity')::numeric(12, 4);
    v_unit_of_measure := COALESCE(NULLIF(trim(COALESCE(v_item->>'unitOfMeasure', '')), ''), 'unit');
    v_gross_total_cents := CASE
      WHEN v_item ? 'grossTotalCents' AND v_item->>'grossTotalCents' IS NOT NULL THEN (v_item->>'grossTotalCents')::bigint
      ELSE NULL
    END;
    v_line_discount_cents := COALESCE((v_item->>'lineDiscountCents')::bigint, 0);
    v_total_price_cents := (v_item->>'totalPriceCents')::bigint;
    v_promo_label := NULLIF(trim(COALESCE(v_item->>'promoLabel', '')), '');

    INSERT INTO public.ticket_items (
      room_id,
      ticket_id,
      name,
      note,
      unit_price_cents,
      quantity,
      unit_of_measure,
      gross_total_cents,
      line_discount_cents,
      total_price_cents,
      promo_label,
      display_order
    )
    VALUES (
      p_room_id,
      v_ticket_id,
      v_name,
      v_note,
      v_unit_price_cents,
      v_quantity,
      v_unit_of_measure,
      v_gross_total_cents,
      v_line_discount_cents,
      v_total_price_cents,
      v_promo_label,
      v_idx
    );

    v_idx := v_idx + 1;
  END LOOP;

  IF p_status = 'active' THEN
    v_snapshot := private.build_ticket_audit_snapshot(v_ticket_id);
    INSERT INTO public.ticket_revisions (
      room_id, ticket_id, edited_by_participant_id, change_summary, before_snapshot, after_snapshot
    )
    VALUES (
      p_room_id, v_ticket_id, v_host_rp_id, 'Creación y publicación del ticket', '{}'::jsonb, v_snapshot
    );

    INSERT INTO public.room_events (
      room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
    )
    VALUES (
      p_room_id, v_host_rp_id, 'user', 'ticket_published', 'ticket', v_ticket_id,
      jsonb_build_object('title', v_clean_title)
    );
  END IF;

  RETURN v_ticket_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.attach_ticket_photo(
  p_ticket_id UUID,
  p_storage_path TEXT,
  p_mime_type TEXT,
  p_size_bytes BIGINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
  v_expected_prefix TEXT;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  SELECT t.*
    INTO v_ticket
    FROM public.tickets t
   WHERE t.id = p_ticket_id
     FOR UPDATE;

  IF v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'Ticket not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_host(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Only room host can attach ticket photos'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ticket.status = 'locked' THEN
    RAISE EXCEPTION 'Locked ticket cannot change photo'
      USING ERRCODE = 'check_violation';
  END IF;

  v_expected_prefix := 'rooms/' || v_ticket.room_id::text || '/tickets/' || v_ticket.id::text || '/';
  IF p_storage_path IS NULL OR left(p_storage_path, char_length(v_expected_prefix)) <> v_expected_prefix THEN
    RAISE EXCEPTION 'Invalid storage path for ticket photo'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.tickets
     SET photo_storage_path = p_storage_path,
         photo_mime_type = p_mime_type,
         photo_size_bytes = p_size_bytes,
         photo_uploaded_at = v_now,
         photo_expires_at = NULL,
         photo_deleted_at = NULL
   WHERE id = p_ticket_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_ticket_review_and_items(
  p_ticket_id UUID,
  p_title TEXT,
  p_merchant_name TEXT DEFAULT NULL,
  p_declared_total_cents BIGINT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_concepts JSONB DEFAULT NULL,
  p_publish BOOLEAN DEFAULT false,
  p_force_delete_consumptions BOOLEAN DEFAULT false,
  p_change_summary TEXT DEFAULT 'Revisión y edición del ticket'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
  v_host_rp_id UUID;
  v_clean_title TEXT;
  v_clean_merchant TEXT;
  v_target_status public.ticket_status;
  v_before_snapshot JSONB;
  v_after_snapshot JSONB;
  v_kept_item_ids UUID[] := ARRAY[]::UUID[];
  v_deleted_consumptions_count INTEGER := 0;
  v_item JSONB;
  v_item_id UUID;
  v_existing_item_id UUID;
  v_assigned_sum NUMERIC(12, 4);
  v_idx INTEGER := 0;
  v_name TEXT;
  v_note TEXT;
  v_unit_price_cents BIGINT;
  v_quantity NUMERIC(12, 4);
  v_unit_of_measure TEXT;
  v_gross_total_cents BIGINT;
  v_line_discount_cents BIGINT;
  v_total_price_cents BIGINT;
  v_promo_label TEXT;
  v_concept JSONB;
  v_was_unpublished BOOLEAN;
  v_summary TEXT;
BEGIN
  SELECT t.*
    INTO v_ticket
    FROM public.tickets t
   WHERE t.id = p_ticket_id
     FOR UPDATE;

  IF v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'Ticket not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_host(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Only room host can edit tickets'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ticket.status IN ('ocr_processing', 'locked') THEN
    RAISE EXCEPTION 'Ticket cannot be edited in status %', v_ticket.status
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_title := trim(COALESCE(p_title, ''));
  IF char_length(v_clean_title) < 1 OR char_length(v_clean_title) > 120 THEN
    RAISE EXCEPTION 'Ticket title must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_merchant := NULLIF(trim(COALESCE(p_merchant_name, '')), '');

  IF p_declared_total_cents IS NOT NULL AND p_declared_total_cents < 0 THEN
    RAISE EXCEPTION 'Declared total cannot be negative'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Items payload must be a JSON array'
      USING ERRCODE = 'check_violation';
  END IF;

  v_was_unpublished := v_ticket.status = 'draft';
  v_target_status := CASE
    WHEN p_publish AND v_ticket.status = 'draft' THEN 'active'::public.ticket_status
    ELSE v_ticket.status
  END;

  IF v_target_status IN ('active', 'ready') AND jsonb_array_length(p_items) < 1 THEN
    RAISE EXCEPTION 'Published ticket must contain at least one item'
      USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(v_ticket.room_id);
  IF v_host_rp_id IS NULL THEN
    RAISE EXCEPTION 'Active host participant not found'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Lock all existing items for this ticket
  PERFORM 1
    FROM public.ticket_items ti
   WHERE ti.ticket_id = p_ticket_id
     FOR UPDATE;

  -- Collect kept item IDs first
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF v_item ? 'id' AND v_item->>'id' IS NOT NULL AND trim(v_item->>'id') <> '' THEN
      v_item_id := (v_item->>'id')::uuid;
      SELECT ti.id
        INTO v_existing_item_id
        FROM public.ticket_items ti
       WHERE ti.id = v_item_id
         AND ti.ticket_id = p_ticket_id
         AND ti.room_id = v_ticket.room_id;

      IF v_existing_item_id IS NULL THEN
        RAISE EXCEPTION 'Invalid item reference for this ticket'
          USING ERRCODE = 'check_violation';
      END IF;

      v_kept_item_ids := array_append(v_kept_item_ids, v_existing_item_id);
    END IF;
  END LOOP;

  -- Check deleted items for assigned consumptions
  SELECT COUNT(*)
    INTO v_deleted_consumptions_count
    FROM public.item_consumptions ic
    JOIN public.ticket_items ti ON ti.id = ic.ticket_item_id
   WHERE ti.ticket_id = p_ticket_id
     AND NOT (ti.id = ANY(v_kept_item_ids));

  IF v_deleted_consumptions_count > 0 AND NOT p_force_delete_consumptions THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'consumptions_exist',
      'consumptions_count', v_deleted_consumptions_count
    );
  END IF;

  -- Check updated items do not reduce quantity below assigned consumptions
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF v_item ? 'id' AND v_item->>'id' IS NOT NULL AND trim(v_item->>'id') <> '' THEN
      v_item_id := (v_item->>'id')::uuid;
      v_quantity := (v_item->>'quantity')::numeric(12, 4);
      v_name := trim(COALESCE(v_item->>'name', ''));

      SELECT COALESCE(SUM(ic.quantity), 0)
        INTO v_assigned_sum
        FROM public.item_consumptions ic
       WHERE ic.ticket_item_id = v_item_id;

      IF v_quantity < v_assigned_sum THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'below_assigned_consumptions',
          'item_name', v_name,
          'assigned_quantity', v_assigned_sum,
          'requested_quantity', v_quantity
        );
      END IF;
    END IF;
  END LOOP;

  v_before_snapshot := private.build_ticket_audit_snapshot(p_ticket_id);

  -- Delete removed items (cascades item_consumptions cleanly when confirmed)
  DELETE FROM public.ticket_items ti
   WHERE ti.ticket_id = p_ticket_id
     AND NOT (ti.id = ANY(v_kept_item_ids));

  -- Upsert/update remaining & new items
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_name := trim(COALESCE(v_item->>'name', ''));
    IF char_length(v_name) < 1 OR char_length(v_name) > 160 THEN
      RAISE EXCEPTION 'Item name must be between 1 and 160 characters'
        USING ERRCODE = 'check_violation';
    END IF;

    v_note := NULLIF(trim(COALESCE(v_item->>'note', '')), '');
    v_unit_price_cents := COALESCE((v_item->>'unitPriceCents')::bigint, 0);
    v_quantity := (v_item->>'quantity')::numeric(12, 4);
    v_unit_of_measure := COALESCE(NULLIF(trim(COALESCE(v_item->>'unitOfMeasure', '')), ''), 'unit');
    v_gross_total_cents := CASE
      WHEN v_item ? 'grossTotalCents' AND v_item->>'grossTotalCents' IS NOT NULL THEN (v_item->>'grossTotalCents')::bigint
      ELSE NULL
    END;
    v_line_discount_cents := COALESCE((v_item->>'lineDiscountCents')::bigint, 0);
    v_total_price_cents := (v_item->>'totalPriceCents')::bigint;
    v_promo_label := NULLIF(trim(COALESCE(v_item->>'promoLabel', '')), '');

    IF v_item ? 'id' AND v_item->>'id' IS NOT NULL AND trim(v_item->>'id') <> '' THEN
      v_item_id := (v_item->>'id')::uuid;
      UPDATE public.ticket_items
         SET name = v_name,
             note = v_note,
             unit_price_cents = v_unit_price_cents,
             quantity = v_quantity,
             unit_of_measure = v_unit_of_measure,
             gross_total_cents = v_gross_total_cents,
             line_discount_cents = v_line_discount_cents,
             total_price_cents = v_total_price_cents,
             promo_label = v_promo_label,
             display_order = v_idx
       WHERE id = v_item_id
         AND ticket_id = p_ticket_id;
    ELSE
      INSERT INTO public.ticket_items (
        room_id,
        ticket_id,
        name,
        note,
        unit_price_cents,
        quantity,
        unit_of_measure,
        gross_total_cents,
        line_discount_cents,
        total_price_cents,
        promo_label,
        display_order
      )
      VALUES (
        v_ticket.room_id,
        p_ticket_id,
        v_name,
        v_note,
        v_unit_price_cents,
        v_quantity,
        v_unit_of_measure,
        v_gross_total_cents,
        v_line_discount_cents,
        v_total_price_cents,
        v_promo_label,
        v_idx
      );
    END IF;

    v_idx := v_idx + 1;
  END LOOP;

  -- Optional ticket-scoped additional concepts replacement (e.g., extracted tax/discount/tip)
  IF p_concepts IS NOT NULL THEN
    IF jsonb_typeof(p_concepts) <> 'array' THEN
      RAISE EXCEPTION 'Concepts payload must be a JSON array'
        USING ERRCODE = 'check_violation';
    END IF;

    DELETE FROM public.additional_concepts ac
     WHERE ac.ticket_id = p_ticket_id
       AND ac.room_id = v_ticket.room_id;

    FOR v_concept IN SELECT * FROM jsonb_array_elements(p_concepts)
    LOOP
      INSERT INTO public.additional_concepts (
        room_id,
        ticket_id,
        created_by_participant_id,
        concept_type,
        label,
        input_mode,
        percentage_value,
        amount_cents,
        distribution_method
      )
      VALUES (
        v_ticket.room_id,
        p_ticket_id,
        v_host_rp_id,
        (v_concept->>'conceptType')::public.concept_type,
        trim(COALESCE(v_concept->>'label', '')),
        COALESCE((v_concept->>'inputMode')::public.concept_input_mode, 'fixed_amount'::public.concept_input_mode),
        CASE
          WHEN v_concept ? 'percentageValue' AND v_concept->>'percentageValue' IS NOT NULL
          THEN (v_concept->>'percentageValue')::numeric(7, 4)
          ELSE NULL
        END,
        (v_concept->>'amountCents')::bigint,
        COALESCE((v_concept->>'distributionMethod')::public.concept_distribution_method, 'proportional'::public.concept_distribution_method)
      );
    END LOOP;
  END IF;

  UPDATE public.tickets
     SET title = v_clean_title,
         merchant_name = v_clean_merchant,
         declared_total_cents = p_declared_total_cents,
         status = v_target_status
   WHERE id = p_ticket_id;

  v_after_snapshot := private.build_ticket_audit_snapshot(p_ticket_id);
  v_summary := COALESCE(NULLIF(trim(COALESCE(p_change_summary, '')), ''), 'Revisión y edición del ticket');

  INSERT INTO public.ticket_revisions (
    room_id, ticket_id, edited_by_participant_id, change_summary, before_snapshot, after_snapshot
  )
  VALUES (
    v_ticket.room_id, p_ticket_id, v_host_rp_id, v_summary, v_before_snapshot, v_after_snapshot
  );

  IF v_target_status IN ('active', 'ready') THEN
    INSERT INTO public.room_events (
      room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
    )
    VALUES (
      v_ticket.room_id,
      v_host_rp_id,
      'user',
      CASE WHEN v_was_unpublished AND p_publish THEN 'ticket_published' ELSE 'ticket_updated' END,
      'ticket',
      p_ticket_id,
      jsonb_build_object('title', v_clean_title)
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'status', v_target_status,
    'deleted_consumptions_count', v_deleted_consumptions_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_ticket_status(
  p_ticket_id UUID,
  p_target_status public.ticket_status
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
  v_host_rp_id UUID;
  v_item_count INTEGER;
  v_before_snapshot JSONB;
  v_after_snapshot JSONB;
  v_event_type TEXT;
BEGIN
  SELECT t.*
    INTO v_ticket
    FROM public.tickets t
   WHERE t.id = p_ticket_id
     FOR UPDATE;

  IF v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'Ticket not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_host(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Only room host can change ticket status'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ticket.status = p_target_status THEN
    RETURN;
  END IF;

  IF p_target_status NOT IN ('active', 'ready', 'locked') THEN
    RAISE EXCEPTION 'Unsupported target ticket status %', p_target_status
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ticket.status = 'ocr_processing' THEN
    RAISE EXCEPTION 'Ticket cannot change status while OCR is running'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ticket.status = 'draft' AND p_target_status <> 'active' THEN
    RAISE EXCEPTION 'Draft ticket must be published to active before transitioning further'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_status = 'active' THEN
    SELECT COUNT(*)
      INTO v_item_count
      FROM public.ticket_items ti
     WHERE ti.ticket_id = p_ticket_id;

    IF v_item_count < 1 THEN
      RAISE EXCEPTION 'Cannot publish ticket without at least one item'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  v_host_rp_id := private.current_participant_id(v_ticket.room_id);
  IF v_host_rp_id IS NULL THEN
    RAISE EXCEPTION 'Active host participant not found'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_before_snapshot := private.build_ticket_audit_snapshot(p_ticket_id);

  UPDATE public.tickets
     SET status = p_target_status
   WHERE id = p_ticket_id;

  v_after_snapshot := private.build_ticket_audit_snapshot(p_ticket_id);

  INSERT INTO public.ticket_revisions (
    room_id, ticket_id, edited_by_participant_id, change_summary, before_snapshot, after_snapshot
  )
  VALUES (
    v_ticket.room_id,
    p_ticket_id,
    v_host_rp_id,
    'Cambio de estado: ' || v_ticket.status::text || ' -> ' || p_target_status::text,
    v_before_snapshot,
    v_after_snapshot
  );

  v_event_type := CASE
    WHEN v_ticket.status = 'draft' AND p_target_status = 'active' THEN 'ticket_published'
    ELSE 'ticket_status_changed'
  END;

  INSERT INTO public.room_events (
    room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
  )
  VALUES (
    v_ticket.room_id, v_host_rp_id, 'user', v_event_type, 'ticket', p_ticket_id,
    jsonb_build_object('title', v_ticket.title, 'status', p_target_status)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_ticket_safely(
  p_ticket_id UUID,
  p_confirm_with_consumptions BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
  v_host_rp_id UUID;
  v_consumptions_count INTEGER := 0;
BEGIN
  SELECT t.*
    INTO v_ticket
    FROM public.tickets t
   WHERE t.id = p_ticket_id
     FOR UPDATE;

  IF v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'Ticket not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_host(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Only room host can delete tickets'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COUNT(*)
    INTO v_consumptions_count
    FROM public.item_consumptions ic
   WHERE ic.ticket_id = p_ticket_id;

  IF v_consumptions_count > 0 AND NOT p_confirm_with_consumptions THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'consumptions_exist',
      'consumptions_count', v_consumptions_count
    );
  END IF;

  v_host_rp_id := private.current_participant_id(v_ticket.room_id);

  -- Explicitly remove consumptions before deleting ticket so fk_ic_ticket_participant_eligible (RESTRICT) never blocks cascade
  DELETE FROM public.item_consumptions ic
   WHERE ic.ticket_id = p_ticket_id;

  DELETE FROM public.tickets
   WHERE id = p_ticket_id;

  IF v_ticket.status IN ('active', 'ready', 'locked') AND v_host_rp_id IS NOT NULL THEN
    INSERT INTO public.room_events (
      room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload
    )
    VALUES (
      v_ticket.room_id, v_host_rp_id, 'user', 'ticket_deleted', 'ticket', p_ticket_id,
      jsonb_build_object('title', v_ticket.title, 'released_consumptions_count', v_consumptions_count)
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'released_consumptions_count', v_consumptions_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_ticket(UUID, TEXT, public.ticket_status, TEXT, BIGINT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_ticket(UUID, TEXT, public.ticket_status, TEXT, BIGINT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.attach_ticket_photo(UUID, TEXT, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_ticket_photo(UUID, TEXT, TEXT, BIGINT) TO authenticated;

REVOKE ALL ON FUNCTION public.save_ticket_review_and_items(UUID, TEXT, TEXT, BIGINT, JSONB, JSONB, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_ticket_review_and_items(UUID, TEXT, TEXT, BIGINT, JSONB, JSONB, BOOLEAN, BOOLEAN, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.set_ticket_status(UUID, public.ticket_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_ticket_status(UUID, public.ticket_status) TO authenticated;

REVOKE ALL ON FUNCTION public.delete_ticket_safely(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_ticket_safely(UUID, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Backend-Only OCR Extraction Persistence (service_role only, never auto-publishes)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_ticket_ocr_processing(p_ticket_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
BEGIN
  SELECT t.*
    INTO v_ticket
    FROM public.tickets t
   WHERE t.id = p_ticket_id
     FOR UPDATE;

  IF v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'Ticket not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_mutable(v_ticket.room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ticket.status = 'locked' THEN
    RAISE EXCEPTION 'Locked ticket cannot run OCR'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.tickets
     SET ocr_status = 'pending',
         status = CASE WHEN status = 'draft' THEN 'ocr_processing'::public.ticket_status ELSE status END
   WHERE id = p_ticket_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_ticket_ocr_extraction(
  p_ticket_id UUID,
  p_ocr_provider TEXT,
  p_ocr_raw_payload JSONB,
  p_ai_model TEXT,
  p_ai_structured_payload JSONB,
  p_confidence_score NUMERIC(5, 4),
  p_ocr_status public.ocr_status,
  p_error_message TEXT DEFAULT NULL,
  p_extracted_merchant TEXT DEFAULT NULL,
  p_extracted_declared_total_cents BIGINT DEFAULT NULL,
  p_replace_draft_items BOOLEAN DEFAULT false,
  p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
  v_extraction_id UUID;
  v_existing_items_count INTEGER := 0;
  v_existing_consumptions_count INTEGER := 0;
  v_item JSONB;
  v_idx INTEGER := 0;
BEGIN
  SELECT t.*
    INTO v_ticket
    FROM public.tickets t
   WHERE t.id = p_ticket_id
     FOR UPDATE;

  IF v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'Ticket not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO public.ticket_ocr_extractions (
    room_id,
    ticket_id,
    ocr_provider,
    ocr_raw_payload,
    ai_model,
    ai_structured_payload,
    confidence_score,
    status,
    error_message
  )
  VALUES (
    v_ticket.room_id,
    p_ticket_id,
    COALESCE(NULLIF(trim(COALESCE(p_ocr_provider, '')), ''), 'ocr_space'),
    p_ocr_raw_payload,
    p_ai_model,
    p_ai_structured_payload,
    p_confidence_score,
    p_ocr_status,
    p_error_message
  )
  RETURNING id INTO v_extraction_id;

  -- Never auto-publish: revert 'ocr_processing' back to 'draft' for mandatory human review
  UPDATE public.tickets
     SET ocr_status = p_ocr_status,
         status = CASE WHEN status = 'ocr_processing' THEN 'draft'::public.ticket_status ELSE status END,
         merchant_name = COALESCE(merchant_name, NULLIF(trim(COALESCE(p_extracted_merchant, '')), '')),
         declared_total_cents = COALESCE(declared_total_cents, p_extracted_declared_total_cents)
   WHERE id = p_ticket_id;

  IF p_ocr_status = 'completed'
     AND p_replace_draft_items
     AND v_ticket.status IN ('draft', 'ocr_processing')
     AND p_items IS NOT NULL
     AND jsonb_typeof(p_items) = 'array' THEN
    SELECT COUNT(*) INTO v_existing_items_count
      FROM public.ticket_items ti
     WHERE ti.ticket_id = p_ticket_id;

    SELECT COUNT(*) INTO v_existing_consumptions_count
      FROM public.item_consumptions ic
     WHERE ic.ticket_id = p_ticket_id;

    IF v_existing_consumptions_count = 0 AND v_existing_items_count = 0 THEN
      FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
      LOOP
        INSERT INTO public.ticket_items (
          room_id,
          ticket_id,
          name,
          note,
          unit_price_cents,
          quantity,
          unit_of_measure,
          gross_total_cents,
          line_discount_cents,
          total_price_cents,
          promo_label,
          display_order
        )
        VALUES (
          v_ticket.room_id,
          p_ticket_id,
          trim(COALESCE(v_item->>'name', 'Producto')),
          NULLIF(trim(COALESCE(v_item->>'note', '')), ''),
          COALESCE((v_item->>'unitPriceCents')::bigint, 0),
          (v_item->>'quantity')::numeric(12, 4),
          COALESCE(NULLIF(trim(COALESCE(v_item->>'unitOfMeasure', '')), ''), 'unit'),
          CASE
            WHEN v_item ? 'grossTotalCents' AND v_item->>'grossTotalCents' IS NOT NULL THEN (v_item->>'grossTotalCents')::bigint
            ELSE NULL
          END,
          COALESCE((v_item->>'lineDiscountCents')::bigint, 0),
          (v_item->>'totalPriceCents')::bigint,
          NULLIF(trim(COALESCE(v_item->>'promoLabel', '')), ''),
          v_idx
        );
        v_idx := v_idx + 1;
      END LOOP;
    END IF;
  END IF;

  RETURN v_extraction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_ticket_ocr_processing(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_ticket_ocr_processing(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.record_ticket_ocr_extraction(UUID, TEXT, JSONB, TEXT, JSONB, NUMERIC, public.ocr_status, TEXT, TEXT, BIGINT, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ticket_ocr_extraction(UUID, TEXT, JSONB, TEXT, JSONB, NUMERIC, public.ocr_status, TEXT, TEXT, BIGINT, BOOLEAN, JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Guest Session RPCs for Published Tickets & Own Consumptions (service_role only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_guest_room_tickets(
  p_session_token_hash TEXT,
  p_room_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_guest_id UUID;
  v_guest_rp_id UUID;
  v_tickets JSONB;
BEGIN
  IF p_room_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT v.guest_identity_id
    INTO v_guest_id
    FROM private.verify_guest_session(p_session_token_hash) v
   LIMIT 1;

  IF v_guest_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT rp.id
    INTO v_guest_rp_id
    FROM public.room_participants rp
   WHERE rp.room_id = p_room_id
     AND rp.participant_kind = 'guest'
     AND rp.guest_identity_id = v_guest_id
     AND rp.status = 'active'
   LIMIT 1;

  IF v_guest_rp_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Strictly published tickets ('active', 'ready', 'locked') where guest is eligible
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', t.id,
      'room_id', t.room_id,
      'created_by_participant_id', t.created_by_participant_id,
      'title', t.title,
      'merchant_name', t.merchant_name,
      'status', t.status,
      'photo_storage_path', CASE WHEN t.photo_deleted_at IS NULL THEN t.photo_storage_path ELSE NULL END,
      'photo_mime_type', t.photo_mime_type,
      'photo_size_bytes', t.photo_size_bytes,
      'photo_expires_at', t.photo_expires_at,
      'ocr_status', t.ocr_status,
      'items_subtotal_cents', t.items_subtotal_cents,
      'declared_total_cents', t.declared_total_cents,
      'created_at', t.created_at,
      'updated_at', t.updated_at,
      'items', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', ti.id,
            'ticket_id', ti.ticket_id,
            'name', ti.name,
            'note', ti.note,
            'unit_price_cents', ti.unit_price_cents,
            'quantity', ti.quantity,
            'unit_of_measure', ti.unit_of_measure,
            'gross_total_cents', ti.gross_total_cents,
            'line_discount_cents', ti.line_discount_cents,
            'total_price_cents', ti.total_price_cents,
            'promo_label', ti.promo_label,
            'display_order', ti.display_order,
            'consumptions', COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', ic.id,
                  'ticket_item_id', ic.ticket_item_id,
                  'participant_id', ic.participant_id,
                  'quantity', ic.quantity,
                  'assignment_source', ic.assignment_source,
                  'allocation_status', ic.allocation_status,
                  'updated_at', ic.updated_at
                )
                ORDER BY ic.created_at, ic.id
              )
              FROM public.item_consumptions ic
              WHERE ic.ticket_item_id = ti.id
            ), '[]'::jsonb)
          )
          ORDER BY ti.display_order, ti.id
        )
        FROM public.ticket_items ti
        WHERE ti.ticket_id = t.id
      ), '[]'::jsonb),
      'eligible_participant_ids', COALESCE((
        SELECT jsonb_agg(tp2.participant_id ORDER BY tp2.created_at, tp2.id)
        FROM public.ticket_participants tp2
        JOIN public.room_participants rp2 ON rp2.id = tp2.participant_id
        WHERE tp2.ticket_id = t.id
          AND tp2.is_eligible = true
          AND rp2.status = 'active'
      ), '[]'::jsonb),
      'concepts', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', ac.id,
            'concept_type', ac.concept_type,
            'label', ac.label,
            'input_mode', ac.input_mode,
            'percentage_value', ac.percentage_value,
            'amount_cents', ac.amount_cents,
            'distribution_method', ac.distribution_method
          )
          ORDER BY ac.created_at, ac.id
        )
        FROM public.additional_concepts ac
        WHERE ac.ticket_id = t.id
      ), '[]'::jsonb)
    )
    ORDER BY t.created_at DESC, t.id
  ), '[]'::jsonb)
    INTO v_tickets
    FROM public.tickets t
    JOIN public.ticket_participants tp
      ON tp.ticket_id = t.id
     AND tp.participant_id = v_guest_rp_id
     AND tp.is_eligible = true
   WHERE t.room_id = p_room_id
     AND t.status IN ('active', 'ready', 'locked');

  RETURN v_tickets;
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_upsert_item_consumption(
  p_session_token_hash TEXT,
  p_ticket_item_id UUID,
  p_quantity NUMERIC(12, 4)
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_guest_id UUID;
  v_item RECORD;
  v_room_status public.room_status;
  v_ticket_status public.ticket_status;
  v_guest_rp_id UUID;
  v_is_eligible BOOLEAN;
  v_other_sum NUMERIC(12, 4);
  v_consumption_id UUID;
BEGIN
  IF p_quantity IS NULL OR p_quantity < 0 THEN
    RAISE EXCEPTION 'Consumption quantity cannot be negative'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT v.guest_identity_id
    INTO v_guest_id
    FROM private.verify_guest_session(p_session_token_hash) v
   LIMIT 1;

  IF v_guest_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired guest session'
      USING ERRCODE = 'insufficient_privilege';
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

  SELECT t.status
    INTO v_ticket_status
    FROM public.tickets t
   WHERE t.id = v_item.ticket_id
     FOR SHARE;

  IF v_ticket_status IS NULL OR v_ticket_status <> 'active' THEN
    RAISE EXCEPTION 'Ticket is not active for consumptions (status: %)', v_ticket_status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT rp.id
    INTO v_guest_rp_id
    FROM public.room_participants rp
   WHERE rp.room_id = v_item.room_id
     AND rp.participant_kind = 'guest'
     AND rp.guest_identity_id = v_guest_id
     AND rp.status = 'active'
   LIMIT 1;

  IF v_guest_rp_id IS NULL THEN
    RAISE EXCEPTION 'Guest is not an active member of this room'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.ticket_participants tp
     WHERE tp.ticket_id = v_item.ticket_id
       AND tp.participant_id = v_guest_rp_id
       AND tp.is_eligible = true
  ) INTO v_is_eligible;

  IF NOT v_is_eligible THEN
    RAISE EXCEPTION 'Guest is not eligible for this ticket'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_quantity = 0 THEN
    DELETE FROM public.item_consumptions ic
     WHERE ic.ticket_item_id = p_ticket_item_id
       AND ic.participant_id = v_guest_rp_id
     RETURNING ic.id INTO v_consumption_id;

    RETURN v_consumption_id;
  END IF;

  SELECT COALESCE(SUM(ic.quantity), 0)
    INTO v_other_sum
    FROM public.item_consumptions ic
   WHERE ic.ticket_item_id = p_ticket_item_id
     AND ic.participant_id <> v_guest_rp_id;

  IF (v_other_sum + p_quantity) > v_item.quantity THEN
    RAISE EXCEPTION 'Assigned quantity (%) exceeds available item quantity (%)',
      (v_other_sum + p_quantity), v_item.quantity
      USING ERRCODE = 'check_violation';
  END IF;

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
    v_guest_rp_id,
    v_guest_rp_id,
    p_quantity,
    'self_assigned',
    'active'
  )
  ON CONFLICT (ticket_item_id, participant_id) DO UPDATE
    SET quantity = EXCLUDED.quantity,
        updated_by_participant_id = v_guest_rp_id,
        assignment_source = 'self_assigned',
        allocation_status = 'active'
  RETURNING id INTO v_consumption_id;

  RETURN v_consumption_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_room_tickets(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_guest_room_tickets(TEXT, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.guest_upsert_item_consumption(TEXT, UUID, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_upsert_item_consumption(TEXT, UUID, NUMERIC) TO service_role;
