-- ============================================================================
-- TicketShare - Configurable Ticket VAT (prices_include_vat + server percentage sync)
-- ============================================================================
-- Adds explicit persisted VAT inclusion mode (`prices_include_vat`) on `public.tickets`,
-- provides deterministic server-side percentage calculation (`BigInt` / exact numeric
-- half-up rounding matching TypeScript `computePercentageAmountCents` and `finalize_room`),
-- keeps `additional_concepts` `amount_cents` synchronized whenever ticket items or concepts
-- change, and extends `create_ticket`, `save_ticket_review_and_items`,
-- `update_ticket_item_quantity`, `record_ticket_ocr_extraction`, `get_guest_room_tickets`,
-- and `private.build_ticket_audit_snapshot`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Persist explicit VAT pricing mode on tickets
-- ----------------------------------------------------------------------------

ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS prices_include_vat BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN public.tickets.prices_include_vat IS
  'TRUE when ticket item prices already include VAT; FALSE when item prices are net before VAT and ticket percentage tax concepts are added on top of items_subtotal_cents.';

-- ----------------------------------------------------------------------------
-- 2. Private deterministic percentage & concept synchronization helpers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.compute_percentage_amount_cents(
  p_base_cents BIGINT,
  p_percentage_value NUMERIC(7, 4)
)
RETURNS BIGINT
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT div(
    (GREATEST(p_base_cents, 0)::numeric * round(p_percentage_value * 10000)::numeric) + 500000,
    1000000
  )::bigint;
$$;

REVOKE ALL ON FUNCTION private.compute_percentage_amount_cents(BIGINT, NUMERIC) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.recompute_ticket_percentage_concepts(p_ticket_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_items_subtotal_cents BIGINT := 0;
BEGIN
  IF p_ticket_id IS NULL THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(ti.total_price_cents), 0)
    INTO v_items_subtotal_cents
    FROM public.ticket_items ti
   WHERE ti.ticket_id = p_ticket_id;

  UPDATE public.additional_concepts ac
     SET amount_cents = private.compute_percentage_amount_cents(
           v_items_subtotal_cents,
           ac.percentage_value
         )
   WHERE ac.ticket_id = p_ticket_id
     AND ac.input_mode = 'percentage'
     AND ac.percentage_value IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.recompute_ticket_percentage_concepts(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.replace_ticket_concepts(
  p_room_id UUID,
  p_ticket_id UUID,
  p_actor_rp_id UUID,
  p_prices_include_vat BOOLEAN,
  p_concepts JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_items_subtotal_cents BIGINT := 0;
  v_concept JSONB;
  v_concept_type public.concept_type;
  v_label TEXT;
  v_input_mode public.concept_input_mode;
  v_percentage_value NUMERIC(7, 4);
  v_amount_cents BIGINT;
  v_distribution_method public.concept_distribution_method;
BEGIN
  IF p_concepts IS NULL THEN
    RETURN;
  END IF;

  IF jsonb_typeof(p_concepts) <> 'array' THEN
    RAISE EXCEPTION 'Concepts payload must be a JSON array'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_actor_rp_id IS NULL THEN
    RAISE EXCEPTION 'Actor participant not found for ticket concepts'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT COALESCE(SUM(ti.total_price_cents), 0)
    INTO v_items_subtotal_cents
    FROM public.ticket_items ti
   WHERE ti.ticket_id = p_ticket_id;

  DELETE FROM public.additional_concepts ac
   WHERE ac.ticket_id = p_ticket_id
     AND ac.room_id = p_room_id;

  FOR v_concept IN SELECT * FROM jsonb_array_elements(p_concepts)
  LOOP
    v_concept_type := (v_concept->>'conceptType')::public.concept_type;
    v_label := trim(COALESCE(v_concept->>'label', ''));
    IF char_length(v_label) < 1 OR char_length(v_label) > 120 THEN
      RAISE EXCEPTION 'Concept label must be between 1 and 120 characters'
        USING ERRCODE = 'check_violation';
    END IF;

    v_input_mode := COALESCE(
      (v_concept->>'inputMode')::public.concept_input_mode,
      'fixed_amount'::public.concept_input_mode
    );
    v_distribution_method := COALESCE(
      (v_concept->>'distributionMethod')::public.concept_distribution_method,
      'proportional'::public.concept_distribution_method
    );

    IF v_input_mode = 'percentage' THEN
      IF NOT (v_concept ? 'percentageValue') OR v_concept->>'percentageValue' IS NULL THEN
        RAISE EXCEPTION 'Percentage concept requires percentageValue'
          USING ERRCODE = 'check_violation';
      END IF;

      v_percentage_value := (v_concept->>'percentageValue')::numeric(7, 4);
      IF v_percentage_value < 0 OR v_percentage_value > 100 THEN
        RAISE EXCEPTION 'Percentage value must be between 0 and 100'
          USING ERRCODE = 'check_violation';
      END IF;

      IF p_prices_include_vat AND v_concept_type = 'tax' THEN
        RAISE EXCEPTION 'Cannot add percentage tax concept when ticket prices include VAT'
          USING ERRCODE = 'check_violation';
      END IF;

      v_amount_cents := private.compute_percentage_amount_cents(
        v_items_subtotal_cents,
        v_percentage_value
      );
    ELSE
      v_percentage_value := NULL;
      IF NOT (v_concept ? 'amountCents') OR v_concept->>'amountCents' IS NULL THEN
        RAISE EXCEPTION 'Fixed amount concept requires amountCents'
          USING ERRCODE = 'check_violation';
      END IF;

      v_amount_cents := (v_concept->>'amountCents')::bigint;
      IF v_amount_cents < 0 THEN
        RAISE EXCEPTION 'Concept amount cannot be negative'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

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
      p_room_id,
      p_ticket_id,
      p_actor_rp_id,
      v_concept_type,
      v_label,
      v_input_mode,
      v_percentage_value,
      v_amount_cents,
      v_distribution_method
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.replace_ticket_concepts(UUID, UUID, UUID, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;

-- Keep percentage concepts automatically synchronized whenever ticket items change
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

  PERFORM private.recompute_ticket_percentage_concepts(v_ticket_id);

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_ticket_items_subtotal() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Audit Snapshot + Item Update Synchronization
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
    'prices_include_vat', t.prices_include_vat,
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

-- ----------------------------------------------------------------------------
-- 4. Extended Host Ticket RPCs (create_ticket & save_ticket_review_and_items)
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.create_ticket(UUID, TEXT, public.ticket_status, TEXT, BIGINT, JSONB);

CREATE OR REPLACE FUNCTION public.create_ticket(
  p_room_id UUID,
  p_title TEXT,
  p_status public.ticket_status DEFAULT 'draft',
  p_merchant_name TEXT DEFAULT NULL,
  p_declared_total_cents BIGINT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_prices_include_vat BOOLEAN DEFAULT true,
  p_concepts JSONB DEFAULT '[]'::jsonb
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
  v_prices_include_vat BOOLEAN := COALESCE(p_prices_include_vat, true);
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

  IF p_concepts IS NOT NULL AND jsonb_typeof(p_concepts) <> 'array' THEN
    RAISE EXCEPTION 'Concepts payload must be a JSON array'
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
    prices_include_vat,
    declared_total_cents
  )
  VALUES (
    p_room_id,
    v_host_rp_id,
    v_clean_title,
    v_clean_merchant,
    p_status,
    'none',
    v_prices_include_vat,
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

  IF p_concepts IS NOT NULL AND jsonb_array_length(p_concepts) > 0 THEN
    PERFORM private.replace_ticket_concepts(
      p_room_id,
      v_ticket_id,
      v_host_rp_id,
      v_prices_include_vat,
      p_concepts
    );
  END IF;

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

REVOKE ALL ON FUNCTION public.create_ticket(UUID, TEXT, public.ticket_status, TEXT, BIGINT, JSONB, BOOLEAN, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_ticket(UUID, TEXT, public.ticket_status, TEXT, BIGINT, JSONB, BOOLEAN, JSONB) TO authenticated;

DROP FUNCTION IF EXISTS public.save_ticket_review_and_items(UUID, TEXT, TEXT, BIGINT, JSONB, JSONB, BOOLEAN, BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION public.save_ticket_review_and_items(
  p_ticket_id UUID,
  p_title TEXT,
  p_merchant_name TEXT DEFAULT NULL,
  p_declared_total_cents BIGINT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_concepts JSONB DEFAULT NULL,
  p_publish BOOLEAN DEFAULT false,
  p_force_delete_consumptions BOOLEAN DEFAULT false,
  p_change_summary TEXT DEFAULT 'Revisión y edición del ticket',
  p_prices_include_vat BOOLEAN DEFAULT NULL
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
  v_effective_prices_include_vat BOOLEAN;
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
  v_effective_prices_include_vat := COALESCE(p_prices_include_vat, v_ticket.prices_include_vat);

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

  -- Replace ticket-scoped concepts using server-computed percentage amounts,
  -- or recompute existing percentage concepts when concepts array was omitted.
  IF p_concepts IS NOT NULL THEN
    PERFORM private.replace_ticket_concepts(
      v_ticket.room_id,
      p_ticket_id,
      v_host_rp_id,
      v_effective_prices_include_vat,
      p_concepts
    );
  ELSE
    PERFORM private.recompute_ticket_percentage_concepts(p_ticket_id);
  END IF;

  UPDATE public.tickets
     SET title = v_clean_title,
         merchant_name = v_clean_merchant,
         prices_include_vat = v_effective_prices_include_vat,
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

REVOKE ALL ON FUNCTION public.save_ticket_review_and_items(UUID, TEXT, TEXT, BIGINT, JSONB, JSONB, BOOLEAN, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_ticket_review_and_items(UUID, TEXT, TEXT, BIGINT, JSONB, JSONB, BOOLEAN, BOOLEAN, TEXT, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Backend-only OCR Extraction Persistence with Initial Tax Mode & Concepts
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.record_ticket_ocr_extraction(UUID, TEXT, JSONB, TEXT, JSONB, NUMERIC, public.ocr_status, TEXT, TEXT, BIGINT, BOOLEAN, JSONB);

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
  p_items JSONB DEFAULT '[]'::jsonb,
  p_extracted_prices_include_vat BOOLEAN DEFAULT NULL,
  p_concepts JSONB DEFAULT NULL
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
  v_existing_concepts_count INTEGER := 0;
  v_effective_prices_include_vat BOOLEAN;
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
    COALESCE(NULLIF(trim(COALESCE(p_ocr_provider, '')), ''), 'deepseek'),
    p_ocr_raw_payload,
    p_ai_model,
    p_ai_structured_payload,
    p_confidence_score,
    p_ocr_status,
    p_error_message
  )
  RETURNING id INTO v_extraction_id;

  SELECT COUNT(*) INTO v_existing_items_count
    FROM public.ticket_items ti
   WHERE ti.ticket_id = p_ticket_id;

  SELECT COUNT(*) INTO v_existing_consumptions_count
    FROM public.item_consumptions ic
   WHERE ic.ticket_id = p_ticket_id;

  SELECT COUNT(*) INTO v_existing_concepts_count
    FROM public.additional_concepts ac
   WHERE ac.ticket_id = p_ticket_id;

  v_effective_prices_include_vat := CASE
    WHEN p_ocr_status = 'completed'
         AND p_replace_draft_items
         AND v_ticket.status IN ('draft', 'ocr_processing')
         AND v_existing_items_count = 0
         AND v_existing_consumptions_count = 0
         AND v_existing_concepts_count = 0
    THEN COALESCE(p_extracted_prices_include_vat, v_ticket.prices_include_vat)
    ELSE v_ticket.prices_include_vat
  END;

  -- Never auto-publish: revert 'ocr_processing' back to 'draft' for mandatory human review
  UPDATE public.tickets
     SET ocr_status = p_ocr_status,
         status = CASE WHEN status = 'ocr_processing' THEN 'draft'::public.ticket_status ELSE status END,
         merchant_name = COALESCE(merchant_name, NULLIF(trim(COALESCE(p_extracted_merchant, '')), '')),
         declared_total_cents = COALESCE(declared_total_cents, p_extracted_declared_total_cents),
         prices_include_vat = v_effective_prices_include_vat
   WHERE id = p_ticket_id;

  IF p_ocr_status = 'completed'
     AND p_replace_draft_items
     AND v_ticket.status IN ('draft', 'ocr_processing')
     AND p_items IS NOT NULL
     AND jsonb_typeof(p_items) = 'array'
     AND v_existing_consumptions_count = 0
     AND v_existing_items_count = 0 THEN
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

    IF p_concepts IS NOT NULL AND v_existing_concepts_count = 0 THEN
      PERFORM private.replace_ticket_concepts(
        v_ticket.room_id,
        p_ticket_id,
        v_ticket.created_by_participant_id,
        v_effective_prices_include_vat,
        p_concepts
      );
    END IF;
  END IF;

  RETURN v_extraction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ticket_ocr_extraction(UUID, TEXT, JSONB, TEXT, JSONB, NUMERIC, public.ocr_status, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ticket_ocr_extraction(UUID, TEXT, JSONB, TEXT, JSONB, NUMERIC, public.ocr_status, TEXT, TEXT, BIGINT, BOOLEAN, JSONB, BOOLEAN, JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Guest Room Tickets Projection (include prices_include_vat)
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
      'prices_include_vat', t.prices_include_vat,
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

REVOKE ALL ON FUNCTION public.get_guest_room_tickets(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_guest_room_tickets(TEXT, UUID) TO service_role;
