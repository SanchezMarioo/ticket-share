-- ============================================================================
-- TicketShare — Migration 007: Align finalize_room() with TypeScript Financial Engine
-- Fixes:
--   1. `equal` distribution includes ALL active eligible participants in scope
--      regardless of whether they consumed products (confirmed product decision).
--   2. Ticket-scoped `proportional` concepts use THAT ticket's item subtotals,
--      not room-wide item subtotals.
--   3. Global `discount_then_tip` applies `(items_total - global_discounts)` base
--      and post-discount net weights to ALL non-discount global concepts (`tax`, `tip`, `other`).
--   4. Exact integer half-up rounding matching BigInt arithmetic in TypeScript.
-- ============================================================================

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
  v_pid TEXT;
  v_tid TEXT;
  v_entry JSONB;
  v_tentry JSONB;
  v_use_net_weights BOOLEAN := false;
BEGIN
  IF NOT private.is_room_host(p_room_id) THEN
    RAISE EXCEPTION 'Only room host can finalize room' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_room FROM public.rooms r WHERE r.id = p_room_id FOR UPDATE;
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
    SELECT 1 FROM public.tickets t WHERE t.room_id = p_room_id AND t.status = 'ocr_processing'
  ) THEN
    RAISE EXCEPTION 'Wait for OCR processing tickets to finish before finalizing' USING ERRCODE = 'check_violation';
  END IF;

  v_host_rp_id := private.current_participant_id(p_room_id);

  FOR v_rp IN SELECT rp.id FROM public.room_participants rp WHERE rp.room_id = p_room_id
  LOOP
    v_bal := jsonb_set(
      v_bal,
      ARRAY[v_rp.id::text],
      '{"explicit":0,"leftover":0,"manual":0,"taxes":0,"tips":0,"others":0,"discounts":0,"adj":0}'::jsonb
    );
  END LOOP;

  -- 1. Ticket items: explicit consumptions + automatic leftover distribution
  FOR v_item IN
    SELECT ti.id, ti.ticket_id, ti.quantity, ti.total_price_cents
      FROM public.ticket_items ti
     WHERE ti.room_id = p_room_id
     ORDER BY ti.ticket_id, ti.display_order ASC, ti.id ASC
  LOOP
    v_items_total := v_items_total + v_item.total_price_cents;
    v_tid := v_item.ticket_id::text;
    IF NOT (v_ticket_item_bal ? v_tid) THEN
      v_ticket_item_bal := jsonb_set(v_ticket_item_bal, ARRAY[v_tid], '{}'::jsonb);
    END IF;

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
      END LOOP;
    END IF;
  END LOOP;

  -- 2. Manual expenses
  FOR v_alloc IN
    SELECT mea.participant_id, COALESCE(SUM(mea.amount_cents), 0) AS sum_cents
      FROM public.manual_expense_allocations mea WHERE mea.room_id = p_room_id GROUP BY mea.participant_id
  LOOP
    v_pid := v_alloc.participant_id::text;
    v_entry := v_bal -> v_pid;
    v_entry := jsonb_set(v_entry, '{manual}', to_jsonb((v_entry->>'manual')::bigint + v_alloc.sum_cents));
    v_bal := jsonb_set(v_bal, ARRAY[v_pid], v_entry);
  END LOOP;

  SELECT COALESCE(SUM(me.amount_cents), 0) INTO v_manual_total
    FROM public.manual_expenses me WHERE me.room_id = p_room_id;

  -- 3. Additional concepts:
  --    Pass A: ticket-scoped concepts (independent_items_subtotal per ticket)
  --    Pass B: global discounts (recorded in v_global_discount_cents & v_global_discount_bal)
  --    Pass C: global non-discount concepts (`tax`, `tip`, `other`) using `discount_then_tip`
  --            (base = items_total - global_discounts, proportional weights = net post-discount if sum > 0)
  FOR v_concept IN
    SELECT ac.* FROM public.additional_concepts ac WHERE ac.room_id = p_room_id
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
        END LOOP;
      ELSIF v_concept.distribution_method = 'equal' THEN
        -- Confirmed rule: equal includes ALL active eligible participants in scope regardless of product consumption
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
        END LOOP;
      END IF;
    END IF;
  END LOOP;

  v_grand_total := GREATEST(0, v_items_total + v_manual_total + v_taxes_total + v_tips_total + v_others_total - v_discounts_total);

  INSERT INTO public.room_balance_snapshots (
    room_id, finalized_by_participant_id, currency, room_grand_total_cents,
    items_total_cents, manual_expenses_total_cents, taxes_total_cents,
    tips_total_cents, others_total_cents, discounts_total_cents
  )
  VALUES (
    p_room_id, v_host_rp_id, v_room.currency, v_grand_total,
    v_items_total, v_manual_total, v_taxes_total, v_tips_total, v_others_total, v_discounts_total
  )
  RETURNING id INTO v_snapshot_id;

  FOR v_rp IN SELECT rp.id, rp.display_name, rp.color_token FROM public.room_participants rp WHERE rp.room_id = p_room_id
  LOOP
    v_entry := v_bal -> v_rp.id::text;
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
