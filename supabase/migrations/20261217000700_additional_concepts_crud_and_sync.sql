-- ============================================================================
-- TicketShare - Complete Additional Concepts CRUD, Server Sync & Guest Reads
-- ============================================================================
-- Completes Fase 13 while preserving all closed financial rules:
-- - Supports global (`ticket_id IS NULL`) and ticket-scoped (`ticket_id IS NOT NULL`)
--   concepts across all types (`tax`, `discount`, `tip`, `other`), input modes
--   (`fixed_amount`, `percentage`) and distribution methods (`proportional`, `equal`, `manual`).
-- - Keeps global percentage concepts synchronized with `discount_then_tip` whenever
--   ticket items or global discounts change (`private.recompute_room_percentage_concepts`).
-- - Extends `private.replace_ticket_concepts` & `get_guest_room_tickets` to support
--   `manual_allocations` in `public.additional_concept_allocations`.
-- - Adds transactional host RPCs (`upsert_additional_concept`, `delete_additional_concept`)
--   and `service_role` guest read RPC (`get_guest_room_additional_concepts`).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Global + Ticket Percentage Sync Helpers (discount_then_tip for room scope)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.recompute_room_percentage_concepts(p_room_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_items_total BIGINT := 0;
  v_global_discount_cents BIGINT := 0;
  v_surcharge_base BIGINT := 0;
BEGIN
  IF p_room_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.rooms r WHERE r.id = p_room_id) THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(ti.total_price_cents), 0)
    INTO v_items_total
    FROM public.ticket_items ti
   WHERE ti.room_id = p_room_id;

  -- Pass 1: global percentage discounts apply against net room items subtotal
  UPDATE public.additional_concepts ac
     SET amount_cents = private.compute_percentage_amount_cents(
           v_items_total,
           ac.percentage_value
         )
   WHERE ac.room_id = p_room_id
     AND ac.ticket_id IS NULL
     AND ac.concept_type = 'discount'
     AND ac.input_mode = 'percentage'
     AND ac.percentage_value IS NOT NULL;

  SELECT COALESCE(SUM(ac.amount_cents), 0)
    INTO v_global_discount_cents
    FROM public.additional_concepts ac
   WHERE ac.room_id = p_room_id
     AND ac.ticket_id IS NULL
     AND ac.concept_type = 'discount';

  -- Pass 2: global non-discount percentage concepts (`tax`, `tip`, `other`) apply after global discounts
  v_surcharge_base := GREATEST(0, v_items_total - v_global_discount_cents);

  UPDATE public.additional_concepts ac
     SET amount_cents = private.compute_percentage_amount_cents(
           v_surcharge_base,
           ac.percentage_value
         )
   WHERE ac.room_id = p_room_id
     AND ac.ticket_id IS NULL
     AND ac.concept_type <> 'discount'
     AND ac.input_mode = 'percentage'
     AND ac.percentage_value IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.recompute_room_percentage_concepts(UUID) FROM PUBLIC, anon, authenticated;

-- Extend sync trigger so both ticket-level and global percentage concepts stay synchronized
CREATE OR REPLACE FUNCTION private.sync_ticket_items_subtotal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket_id UUID;
  v_room_id UUID;
BEGIN
  v_ticket_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.ticket_id ELSE NEW.ticket_id END;
  v_room_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.room_id ELSE NEW.room_id END;

  UPDATE public.tickets t
     SET items_subtotal_cents = COALESCE((
       SELECT SUM(ti.total_price_cents)
         FROM public.ticket_items ti
        WHERE ti.ticket_id = v_ticket_id
     ), 0)
   WHERE t.id = v_ticket_id;

  PERFORM private.recompute_ticket_percentage_concepts(v_ticket_id);
  PERFORM private.recompute_room_percentage_concepts(v_room_id);

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_ticket_items_subtotal() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Extend replace_ticket_concepts with manual_allocations & room sync
-- ----------------------------------------------------------------------------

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
  v_concept_id UUID;
  v_concept_type public.concept_type;
  v_label TEXT;
  v_input_mode public.concept_input_mode;
  v_percentage_value NUMERIC(7, 4);
  v_amount_cents BIGINT;
  v_distribution_method public.concept_distribution_method;
  v_manual_allocs JSONB;
  v_alloc JSONB;
  v_alloc_pid UUID;
  v_alloc_amount BIGINT;
  v_alloc_sum BIGINT;
  v_seen_pids UUID[];
  v_pid_valid BOOLEAN;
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

    IF v_distribution_method = 'manual' AND v_input_mode = 'percentage' THEN
      RAISE EXCEPTION 'Manual distribution cannot be combined with percentage input mode'
        USING ERRCODE = 'check_violation';
    END IF;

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
    )
    RETURNING id INTO v_concept_id;

    IF v_distribution_method = 'manual' THEN
      v_manual_allocs := COALESCE(v_concept->'manualAllocations', '[]'::jsonb);
      IF jsonb_typeof(v_manual_allocs) <> 'array' THEN
        RAISE EXCEPTION 'manualAllocations must be a JSON array'
          USING ERRCODE = 'check_violation';
      END IF;

      v_alloc_sum := 0;
      v_seen_pids := ARRAY[]::UUID[];

      FOR v_alloc IN SELECT * FROM jsonb_array_elements(v_manual_allocs)
      LOOP
        v_alloc_pid := (v_alloc->>'participantId')::uuid;
        v_alloc_amount := (v_alloc->>'amountCents')::bigint;

        IF v_alloc_pid = ANY(v_seen_pids) THEN
          RAISE EXCEPTION 'Duplicate participant in manual allocations'
            USING ERRCODE = 'check_violation';
        END IF;

        IF v_alloc_amount IS NULL OR v_alloc_amount < 0 OR v_alloc_amount > v_amount_cents THEN
          RAISE EXCEPTION 'Manual allocation amount must be between 0 and concept total'
            USING ERRCODE = 'check_violation';
        END IF;

        SELECT EXISTS (
          SELECT 1
            FROM public.room_participants rp
            JOIN public.ticket_participants tp
              ON tp.participant_id = rp.id
             AND tp.ticket_id = p_ticket_id
           WHERE rp.id = v_alloc_pid
             AND rp.room_id = p_room_id
             AND rp.status = 'active'
             AND tp.is_eligible = true
        ) INTO v_pid_valid;

        IF NOT v_pid_valid THEN
          RAISE EXCEPTION 'Manual allocation participant is not active and eligible for this ticket'
            USING ERRCODE = 'check_violation';
        END IF;

        v_seen_pids := array_append(v_seen_pids, v_alloc_pid);
        v_alloc_sum := v_alloc_sum + v_alloc_amount;

        INSERT INTO public.additional_concept_allocations (
          room_id,
          additional_concept_id,
          participant_id,
          base_amount_cents,
          cent_adjustment_cents,
          final_allocated_cents,
          is_manual_override
        )
        VALUES (
          p_room_id,
          v_concept_id,
          v_alloc_pid,
          v_alloc_amount,
          0,
          v_alloc_amount,
          true
        );
      END LOOP;

      IF v_alloc_sum <> v_amount_cents THEN
        RAISE EXCEPTION 'Manual allocations sum (%) must equal concept amount (%)',
          v_alloc_sum, v_amount_cents
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END LOOP;

  PERFORM private.recompute_room_percentage_concepts(p_room_id);
END;
$$;

REVOKE ALL ON FUNCTION private.replace_ticket_concepts(UUID, UUID, UUID, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Audit Snapshot helper: include manual_allocations in ticket concepts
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
          'distribution_method', ac.distribution_method,
          'manual_allocations', COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'participant_id', aca.participant_id,
                'amount_cents', aca.final_allocated_cents
              )
              ORDER BY aca.participant_id
            )
            FROM public.additional_concept_allocations aca
            WHERE aca.additional_concept_id = ac.id
          ), '[]'::jsonb)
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
-- 4. Transactional Host RPCs: upsert_additional_concept & delete_additional_concept
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.upsert_additional_concept(
  p_room_id UUID,
  p_concept_id UUID DEFAULT NULL,
  p_ticket_id UUID DEFAULT NULL,
  p_concept_type public.concept_type DEFAULT 'other',
  p_label TEXT DEFAULT '',
  p_input_mode public.concept_input_mode DEFAULT 'fixed_amount',
  p_percentage_value NUMERIC(7, 4) DEFAULT NULL,
  p_amount_cents BIGINT DEFAULT NULL,
  p_distribution_method public.concept_distribution_method DEFAULT 'proportional',
  p_manual_allocations JSONB DEFAULT '[]'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room_status public.room_status;
  v_host_rp_id UUID;
  v_clean_label TEXT;
  v_ticket public.tickets%ROWTYPE;
  v_existing public.additional_concepts%ROWTYPE;
  v_target_id UUID;
  v_effective_amount_cents BIGINT := 0;
  v_effective_pct NUMERIC(7, 4) := NULL;
  v_alloc JSONB;
  v_alloc_pid UUID;
  v_alloc_amount BIGINT;
  v_alloc_sum BIGINT := 0;
  v_seen_pids UUID[] := ARRAY[]::UUID[];
  v_pid_valid BOOLEAN;
  v_is_create BOOLEAN := (p_concept_id IS NULL);
BEGIN
  IF p_room_id IS NULL THEN
    RAISE EXCEPTION 'Room ID is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can manage additional concepts'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(p_room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT r.status
    INTO v_room_status
    FROM public.rooms r
   WHERE r.id = p_room_id
     FOR UPDATE;

  IF v_room_status IS NULL THEN
    RAISE EXCEPTION 'Room not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);
  IF v_host_rp_id IS NULL THEN
    RAISE EXCEPTION 'Active host participant not found'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean_label := trim(COALESCE(p_label, ''));
  IF char_length(v_clean_label) < 1 OR char_length(v_clean_label) > 120 THEN
    RAISE EXCEPTION 'Concept label must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_distribution_method = 'manual' AND p_input_mode = 'percentage' THEN
    RAISE EXCEPTION 'Manual distribution requires fixed_amount input mode'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_ticket_id IS NOT NULL THEN
    SELECT t.*
      INTO v_ticket
      FROM public.tickets t
     WHERE t.id = p_ticket_id
       AND t.room_id = p_room_id
       FOR UPDATE;

    IF v_ticket.id IS NULL THEN
      RAISE EXCEPTION 'Ticket not found in room'
        USING ERRCODE = 'no_data_found';
    END IF;

    IF v_ticket.status IN ('ocr_processing', 'locked') THEN
      RAISE EXCEPTION 'Ticket concepts cannot be edited in status %', v_ticket.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_ticket.prices_include_vat AND p_concept_type = 'tax' AND p_input_mode = 'percentage' THEN
      RAISE EXCEPTION 'Cannot add percentage tax concept when ticket prices include VAT'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF p_concept_id IS NOT NULL THEN
    SELECT ac.*
      INTO v_existing
      FROM public.additional_concepts ac
     WHERE ac.id = p_concept_id
       AND ac.room_id = p_room_id
       FOR UPDATE;

    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'Additional concept not found in room'
        USING ERRCODE = 'no_data_found';
    END IF;

    IF v_existing.ticket_id IS NOT NULL AND v_existing.ticket_id IS DISTINCT FROM p_ticket_id THEN
      IF EXISTS (
        SELECT 1
          FROM public.tickets ot
         WHERE ot.id = v_existing.ticket_id
           AND ot.status IN ('ocr_processing', 'locked')
      ) THEN
        RAISE EXCEPTION 'Source ticket is locked and concept cannot be moved'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  IF p_input_mode = 'percentage' THEN
    IF p_percentage_value IS NULL OR p_percentage_value < 0 OR p_percentage_value > 100 THEN
      RAISE EXCEPTION 'Percentage value must be between 0 and 100'
        USING ERRCODE = 'check_violation';
    END IF;
    v_effective_pct := p_percentage_value;
    v_effective_amount_cents := 0;
  ELSE
    IF p_amount_cents IS NULL OR p_amount_cents < 0 THEN
      RAISE EXCEPTION 'Fixed amount must be non-negative'
        USING ERRCODE = 'check_violation';
    END IF;
    v_effective_pct := NULL;
    v_effective_amount_cents := p_amount_cents;
  END IF;

  IF v_is_create THEN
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
      v_host_rp_id,
      p_concept_type,
      v_clean_label,
      p_input_mode,
      v_effective_pct,
      v_effective_amount_cents,
      p_distribution_method
    )
    RETURNING id INTO v_target_id;
  ELSE
    UPDATE public.additional_concepts
       SET ticket_id = p_ticket_id,
           concept_type = p_concept_type,
           label = v_clean_label,
           input_mode = p_input_mode,
           percentage_value = v_effective_pct,
           amount_cents = v_effective_amount_cents,
           distribution_method = p_distribution_method
     WHERE id = p_concept_id
       AND room_id = p_room_id;

    v_target_id := p_concept_id;
  END IF;

  DELETE FROM public.additional_concept_allocations aca
   WHERE aca.additional_concept_id = v_target_id;

  IF p_distribution_method = 'manual' THEN
    IF p_manual_allocations IS NULL OR jsonb_typeof(p_manual_allocations) <> 'array' THEN
      RAISE EXCEPTION 'Manual allocations must be a JSON array'
        USING ERRCODE = 'check_violation';
    END IF;

    IF jsonb_array_length(p_manual_allocations) = 0 AND v_effective_amount_cents > 0 THEN
      RAISE EXCEPTION 'Manual distribution requires participant allocations'
        USING ERRCODE = 'check_violation';
    END IF;

    FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_manual_allocations)
    LOOP
      v_alloc_pid := (v_alloc->>'participantId')::uuid;
      v_alloc_amount := (v_alloc->>'amountCents')::bigint;

      IF v_alloc_pid = ANY(v_seen_pids) THEN
        RAISE EXCEPTION 'Duplicate participant in manual allocations'
          USING ERRCODE = 'check_violation';
      END IF;

      IF v_alloc_amount IS NULL OR v_alloc_amount < 0 OR v_alloc_amount > v_effective_amount_cents THEN
        RAISE EXCEPTION 'Manual allocation amount must be between 0 and concept total'
          USING ERRCODE = 'check_violation';
      END IF;

      IF p_ticket_id IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1
            FROM public.room_participants rp
            JOIN public.ticket_participants tp
              ON tp.participant_id = rp.id
             AND tp.ticket_id = p_ticket_id
           WHERE rp.id = v_alloc_pid
             AND rp.room_id = p_room_id
             AND rp.status = 'active'
             AND tp.is_eligible = true
        ) INTO v_pid_valid;
      ELSE
        SELECT EXISTS (
          SELECT 1
            FROM public.room_participants rp
           WHERE rp.id = v_alloc_pid
             AND rp.room_id = p_room_id
             AND rp.status = 'active'
        ) INTO v_pid_valid;
      END IF;

      IF NOT v_pid_valid THEN
        RAISE EXCEPTION 'Manual allocation participant is not active and eligible in this scope'
          USING ERRCODE = 'check_violation';
      END IF;

      v_seen_pids := array_append(v_seen_pids, v_alloc_pid);
      v_alloc_sum := v_alloc_sum + v_alloc_amount;

      INSERT INTO public.additional_concept_allocations (
        room_id,
        additional_concept_id,
        participant_id,
        base_amount_cents,
        cent_adjustment_cents,
        final_allocated_cents,
        is_manual_override
      )
      VALUES (
        p_room_id,
        v_target_id,
        v_alloc_pid,
        v_alloc_amount,
        0,
        v_alloc_amount,
        true
      );
    END LOOP;

    IF v_alloc_sum <> v_effective_amount_cents THEN
      RAISE EXCEPTION 'Manual allocations sum (%) must equal concept amount (%)',
        v_alloc_sum, v_effective_amount_cents
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Synchronize server-calculated amount_cents on ticket or global percentage concepts
  IF p_ticket_id IS NOT NULL THEN
    PERFORM private.recompute_ticket_percentage_concepts(p_ticket_id);
  END IF;
  PERFORM private.recompute_room_percentage_concepts(p_room_id);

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
    CASE WHEN v_is_create THEN 'concept_created' ELSE 'concept_updated' END,
    'additional_concept',
    v_target_id,
    jsonb_build_object(
      'label', v_clean_label,
      'concept_type', p_concept_type,
      'scope', CASE WHEN p_ticket_id IS NULL THEN 'room' ELSE 'ticket' END
    )
  );

  RETURN v_target_id;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_additional_concept(UUID, UUID, UUID, public.concept_type, TEXT, public.concept_input_mode, NUMERIC, BIGINT, public.concept_distribution_method, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_additional_concept(UUID, UUID, UUID, public.concept_type, TEXT, public.concept_input_mode, NUMERIC, BIGINT, public.concept_distribution_method, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_additional_concept(p_concept_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.additional_concepts%ROWTYPE;
  v_host_rp_id UUID;
BEGIN
  IF p_concept_id IS NULL THEN
    RAISE EXCEPTION 'Concept ID is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ac.*
    INTO v_existing
    FROM public.additional_concepts ac
   WHERE ac.id = p_concept_id
     FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'Additional concept not found'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT private.is_room_host(v_existing.room_id) THEN
    RAISE EXCEPTION 'Only room host can delete additional concepts'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT private.is_room_mutable(v_existing.room_id) THEN
    RAISE EXCEPTION 'Room is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_existing.ticket_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
        FROM public.tickets t
       WHERE t.id = v_existing.ticket_id
         AND t.status IN ('ocr_processing', 'locked')
    ) THEN
      RAISE EXCEPTION 'Cannot delete concept of a locked or OCR-processing ticket'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  v_host_rp_id := private.current_participant_id(v_existing.room_id);

  DELETE FROM public.additional_concepts ac
   WHERE ac.id = p_concept_id;

  PERFORM private.recompute_room_percentage_concepts(v_existing.room_id);

  IF v_host_rp_id IS NOT NULL THEN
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
      v_existing.room_id,
      v_host_rp_id,
      'user',
      'concept_deleted',
      'additional_concept',
      p_concept_id,
      jsonb_build_object(
        'label', v_existing.label,
        'concept_type', v_existing.concept_type,
        'scope', CASE WHEN v_existing.ticket_id IS NULL THEN 'room' ELSE 'ticket' END
      )
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_additional_concept(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_additional_concept(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Guest Read RPCs: Include manual_allocations in tickets + Global concepts RPC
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
            'distribution_method', ac.distribution_method,
            'manual_allocations', COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'participant_id', aca.participant_id,
                  'amount_cents', aca.final_allocated_cents
                )
                ORDER BY aca.participant_id
              )
              FROM public.additional_concept_allocations aca
              WHERE aca.additional_concept_id = ac.id
            ), '[]'::jsonb)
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

CREATE OR REPLACE FUNCTION public.get_guest_room_additional_concepts(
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
  v_concepts JSONB;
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

  -- Returns room-global concepts plus published & guest-eligible ticket concepts with manual allocations
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', ac.id,
      'room_id', ac.room_id,
      'ticket_id', ac.ticket_id,
      'concept_type', ac.concept_type,
      'label', ac.label,
      'input_mode', ac.input_mode,
      'percentage_value', ac.percentage_value,
      'amount_cents', ac.amount_cents,
      'distribution_method', ac.distribution_method,
      'created_at', ac.created_at,
      'updated_at', ac.updated_at,
      'manual_allocations', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'participant_id', aca.participant_id,
            'amount_cents', aca.final_allocated_cents
          )
          ORDER BY aca.participant_id
        )
        FROM public.additional_concept_allocations aca
        WHERE aca.additional_concept_id = ac.id
      ), '[]'::jsonb)
    )
    ORDER BY (ac.ticket_id IS NULL) DESC, ac.created_at ASC, ac.id ASC
  ), '[]'::jsonb)
    INTO v_concepts
    FROM public.additional_concepts ac
    LEFT JOIN public.tickets t ON t.id = ac.ticket_id
   WHERE ac.room_id = p_room_id
     AND (
       ac.ticket_id IS NULL
       OR (
         t.status IN ('active', 'ready', 'locked')
         AND EXISTS (
           SELECT 1
             FROM public.ticket_participants tp
            WHERE tp.ticket_id = ac.ticket_id
              AND tp.participant_id = v_guest_rp_id
              AND tp.is_eligible = true
         )
       )
     );

  RETURN v_concepts;
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_room_additional_concepts(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_guest_room_additional_concepts(TEXT, UUID) TO service_role;
