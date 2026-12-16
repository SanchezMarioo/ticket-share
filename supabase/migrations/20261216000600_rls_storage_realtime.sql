-- ============================================================================
-- TicketShare — Migration 006: Row Level Security, Storage & Realtime Policies
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Section 5.2)
-- ============================================================================

-- Grant USAGE on private schema and EXECUTE on RLS helpers only (PostgREST does not expose `private`)
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_guest_identity_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_participant_id(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_room_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_room_host(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_room_mutable(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_ticket_eligible(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 1. Enable RLS on all 26 Public Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_currency_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_access_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_identity_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_ocr_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_expense_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.additional_concepts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.additional_concept_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_balance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participant_balance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_deletion_queue ENABLE ROW LEVEL SECURITY;

-- Column-level update restrictions for authenticated role
REVOKE UPDATE ON public.users FROM authenticated;
GRANT UPDATE (display_name, short_name, avatar_url, default_color) ON public.users TO authenticated;

REVOKE UPDATE ON public.guest_identities FROM authenticated;
GRANT UPDATE (display_name, short_name, avatar_color) ON public.guest_identities TO authenticated;

REVOKE UPDATE ON public.notifications FROM authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Policies: Users, Preferences, Statistics
-- ----------------------------------------------------------------------------

CREATE POLICY users_select_own
  ON public.users FOR SELECT TO authenticated
  USING (id = (SELECT private.current_app_user_id()));

CREATE POLICY users_update_own
  ON public.users FOR UPDATE TO authenticated
  USING (id = (SELECT private.current_app_user_id()))
  WITH CHECK (id = (SELECT private.current_app_user_id()));

CREATE POLICY user_preferences_select_own
  ON public.user_preferences FOR SELECT TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()));

CREATE POLICY user_preferences_insert_own
  ON public.user_preferences FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

CREATE POLICY user_preferences_update_own
  ON public.user_preferences FOR UPDATE TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

CREATE POLICY user_statistics_select_own
  ON public.user_statistics FOR SELECT TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()));

CREATE POLICY user_currency_statistics_select_own
  ON public.user_currency_statistics FOR SELECT TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()));

-- ----------------------------------------------------------------------------
-- 3. Policies: Guest Identities & Denied Internal Tables
-- ----------------------------------------------------------------------------

CREATE POLICY guest_identities_select_own
  ON public.guest_identities FOR SELECT TO authenticated
  USING (id = (SELECT private.current_guest_identity_id()));

CREATE POLICY guest_identities_update_own
  ON public.guest_identities FOR UPDATE TO authenticated
  USING (id = (SELECT private.current_guest_identity_id()) AND converted_to_user_id IS NULL)
  WITH CHECK (id = (SELECT private.current_guest_identity_id()) AND converted_to_user_id IS NULL);

CREATE POLICY guest_sessions_deny_all
  ON public.guest_sessions FOR ALL TO authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY room_access_secrets_deny_all
  ON public.room_access_secrets FOR ALL TO authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY storage_deletion_queue_deny_all
  ON public.storage_deletion_queue FOR ALL TO authenticated
  USING (false) WITH CHECK (false);

-- ----------------------------------------------------------------------------
-- 4. Policies: Rooms, Invitations, Participants & Conflicts
-- ----------------------------------------------------------------------------

CREATE POLICY rooms_select_member
  ON public.rooms FOR SELECT TO authenticated
  USING ((SELECT private.is_room_member(id)));

CREATE POLICY rooms_insert_registered_host
  ON public.rooms FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.current_app_user_id()) IS NOT NULL
    AND host_user_id = (SELECT private.current_app_user_id())
  );

CREATE POLICY rooms_update_host
  ON public.rooms FOR UPDATE TO authenticated
  USING ((SELECT private.is_room_host(id)))
  WITH CHECK ((SELECT private.is_room_host(id)));

CREATE POLICY rooms_delete_host
  ON public.rooms FOR DELETE TO authenticated
  USING ((SELECT private.is_room_host(id)));

CREATE POLICY room_invitations_host_all
  ON public.room_invitations FOR ALL TO authenticated
  USING ((SELECT private.is_room_host(room_id)))
  WITH CHECK ((SELECT private.is_room_host(room_id)));

CREATE POLICY room_participants_select_member
  ON public.room_participants FOR SELECT TO authenticated
  USING ((SELECT private.is_room_member(room_id)));

CREATE POLICY room_participants_insert_managed_host
  ON public.room_participants FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
    AND participant_kind = 'managed'
    AND role = 'participant'
  );

CREATE POLICY room_participants_update_self_or_host
  ON public.room_participants FOR UPDATE TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    OR (
      id = (SELECT private.current_participant_id(room_id))
      AND (SELECT private.is_room_mutable(room_id))
    )
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    OR (
      id = (SELECT private.current_participant_id(room_id))
      AND (SELECT private.is_room_mutable(room_id))
    )
  );

CREATE POLICY room_identity_conflicts_select_host_or_involved
  ON public.room_identity_conflicts FOR SELECT TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    OR source_participant_id = (SELECT private.current_participant_id(room_id))
    OR target_participant_id = (SELECT private.current_participant_id(room_id))
  );

CREATE POLICY room_identity_conflicts_update_host
  ON public.room_identity_conflicts FOR UPDATE TO authenticated
  USING ((SELECT private.is_room_host(room_id)))
  WITH CHECK ((SELECT private.is_room_host(room_id)));

-- ----------------------------------------------------------------------------
-- 5. Policies: Tickets, Eligibility, OCR, Revisions, Items & Consumptions
-- ----------------------------------------------------------------------------

CREATE POLICY tickets_select_eligible
  ON public.tickets FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_eligible(id)));

CREATE POLICY tickets_insert_host
  ON public.tickets FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY tickets_update_host
  ON public.tickets FOR UPDATE TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY tickets_delete_host
  ON public.tickets FOR DELETE TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY ticket_participants_select_member
  ON public.ticket_participants FOR SELECT TO authenticated
  USING ((SELECT private.is_room_member(room_id)));

CREATE POLICY ticket_participants_mutate_host
  ON public.ticket_participants FOR ALL TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY ticket_ocr_extractions_select_host
  ON public.ticket_ocr_extractions FOR SELECT TO authenticated
  USING ((SELECT private.is_room_host(room_id)));

CREATE POLICY ticket_revisions_select_eligible
  ON public.ticket_revisions FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_eligible(ticket_id)));

CREATE POLICY ticket_items_select_eligible
  ON public.ticket_items FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_eligible(ticket_id)));

CREATE POLICY ticket_items_mutate_host
  ON public.ticket_items FOR ALL TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY item_consumptions_select_eligible
  ON public.item_consumptions FOR SELECT TO authenticated
  USING ((SELECT private.is_ticket_eligible(ticket_id)));

CREATE POLICY item_consumptions_mutate_self_or_host
  ON public.item_consumptions FOR ALL TO authenticated
  USING (
    (SELECT private.is_room_mutable(room_id))
    AND (SELECT private.is_ticket_eligible(ticket_id))
    AND (
      participant_id = (SELECT private.current_participant_id(room_id))
      OR (SELECT private.is_room_host(room_id))
    )
  )
  WITH CHECK (
    (SELECT private.is_room_mutable(room_id))
    AND (SELECT private.is_ticket_eligible(ticket_id))
    AND (
      participant_id = (SELECT private.current_participant_id(room_id))
      OR (SELECT private.is_room_host(room_id))
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Policies: Manual Expenses, Additional Concepts, Snapshots, Events, Notifs
-- ----------------------------------------------------------------------------

CREATE POLICY manual_expenses_select_member
  ON public.manual_expenses FOR SELECT TO authenticated
  USING (
    (SELECT private.is_room_member(room_id))
    AND (ticket_id IS NULL OR (SELECT private.is_ticket_eligible(ticket_id)))
  );

CREATE POLICY manual_expenses_mutate_host
  ON public.manual_expenses FOR ALL TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY manual_expense_allocations_select_member
  ON public.manual_expense_allocations FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.manual_expenses me
       WHERE me.id = manual_expense_id
         AND (SELECT private.is_room_member(me.room_id))
         AND (me.ticket_id IS NULL OR (SELECT private.is_ticket_eligible(me.ticket_id)))
    )
  );

CREATE POLICY manual_expense_allocations_mutate_host
  ON public.manual_expense_allocations FOR ALL TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY additional_concepts_select_member
  ON public.additional_concepts FOR SELECT TO authenticated
  USING (
    (SELECT private.is_room_member(room_id))
    AND (ticket_id IS NULL OR (SELECT private.is_ticket_eligible(ticket_id)))
  );

CREATE POLICY additional_concepts_mutate_host
  ON public.additional_concepts FOR ALL TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY additional_concept_allocations_select_member
  ON public.additional_concept_allocations FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.additional_concepts ac
       WHERE ac.id = additional_concept_id
         AND (SELECT private.is_room_member(ac.room_id))
         AND (ac.ticket_id IS NULL OR (SELECT private.is_ticket_eligible(ac.ticket_id)))
    )
  );

CREATE POLICY additional_concept_allocations_mutate_host
  ON public.additional_concept_allocations FOR ALL TO authenticated
  USING (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_host(room_id))
    AND (SELECT private.is_room_mutable(room_id))
  );

CREATE POLICY room_balance_snapshots_select_member
  ON public.room_balance_snapshots FOR SELECT TO authenticated
  USING ((SELECT private.is_room_member(room_id)));

CREATE POLICY participant_balance_snapshots_select_member
  ON public.participant_balance_snapshots FOR SELECT TO authenticated
  USING ((SELECT private.is_room_member(room_id)));

CREATE POLICY room_events_select_member
  ON public.room_events FOR SELECT TO authenticated
  USING ((SELECT private.is_room_member(room_id)));

CREATE POLICY notifications_select_own
  ON public.notifications FOR SELECT TO authenticated
  USING (
    recipient_user_id = (SELECT private.current_app_user_id())
    OR recipient_guest_id = (SELECT private.current_guest_identity_id())
  );

CREATE POLICY notifications_update_own
  ON public.notifications FOR UPDATE TO authenticated
  USING (
    recipient_user_id = (SELECT private.current_app_user_id())
    OR recipient_guest_id = (SELECT private.current_guest_identity_id())
  )
  WITH CHECK (
    recipient_user_id = (SELECT private.current_app_user_id())
    OR recipient_guest_id = (SELECT private.current_guest_identity_id())
  );

CREATE POLICY notifications_delete_own
  ON public.notifications FOR DELETE TO authenticated
  USING (
    recipient_user_id = (SELECT private.current_app_user_id())
    OR recipient_guest_id = (SELECT private.current_guest_identity_id())
  );

-- ----------------------------------------------------------------------------
-- 7. Storage Bucket: Private 'ticket-photos' & RLS on storage.objects
-- Path convention: rooms/{room_id}/tickets/{ticket_id}/{asset_uuid}.{ext}
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ticket-photos',
  'ticket-photos',
  false,
  15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 15728640,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

CREATE POLICY ticket_photos_select_eligible
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'ticket-photos'
    AND (storage.foldername(name))[1] = 'rooms'
    AND (storage.foldername(name))[3] = 'tickets'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[4] ~* '^[0-9a-f-]{36}$'
    AND (SELECT private.is_ticket_eligible((storage.foldername(name))[4]::uuid))
    AND EXISTS (
      SELECT 1
        FROM public.tickets t
       WHERE t.id = (storage.foldername(name))[4]::uuid
         AND t.room_id = (storage.foldername(name))[2]::uuid
         AND t.photo_deleted_at IS NULL
    )
  );

CREATE POLICY ticket_photos_insert_host
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'ticket-photos'
    AND (storage.foldername(name))[1] = 'rooms'
    AND (storage.foldername(name))[3] = 'tickets'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[4] ~* '^[0-9a-f-]{36}$'
    AND (SELECT private.is_room_host((storage.foldername(name))[2]::uuid))
    AND (SELECT private.is_room_mutable((storage.foldername(name))[2]::uuid))
  );

CREATE POLICY ticket_photos_update_host
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'ticket-photos'
    AND (storage.foldername(name))[1] = 'rooms'
    AND (storage.foldername(name))[3] = 'tickets'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[4] ~* '^[0-9a-f-]{36}$'
    AND (SELECT private.is_room_host((storage.foldername(name))[2]::uuid))
    AND (SELECT private.is_room_mutable((storage.foldername(name))[2]::uuid))
  )
  WITH CHECK (
    bucket_id = 'ticket-photos'
    AND (storage.foldername(name))[1] = 'rooms'
    AND (storage.foldername(name))[3] = 'tickets'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[4] ~* '^[0-9a-f-]{36}$'
    AND (SELECT private.is_room_host((storage.foldername(name))[2]::uuid))
    AND (SELECT private.is_room_mutable((storage.foldername(name))[2]::uuid))
  );

CREATE POLICY ticket_photos_delete_host
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'ticket-photos'
    AND (storage.foldername(name))[1] = 'rooms'
    AND (storage.foldername(name))[3] = 'tickets'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[4] ~* '^[0-9a-f-]{36}$'
    AND (SELECT private.is_room_host((storage.foldername(name))[2]::uuid))
    AND (SELECT private.is_room_mutable((storage.foldername(name))[2]::uuid))
  );

-- ----------------------------------------------------------------------------
-- 8. Realtime Private Broadcast Authorization (realtime.messages)
-- ----------------------------------------------------------------------------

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
        AND (SELECT private.is_ticket_eligible(split_part((SELECT realtime.topic()), ':', 4)::uuid))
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
