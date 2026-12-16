-- ============================================================================
-- TicketShare — Migration 002: Core Tables (26 Entities), FKs, CHECKs & Indexes
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Section 3)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 3.1 Users, Preferences & Historical Statistics
-- ----------------------------------------------------------------------------

CREATE TABLE public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id TEXT NOT NULL UNIQUE CHECK (clerk_user_id ~ '^user_[A-Za-z0-9]+$'),
  email TEXT NOT NULL,
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
  short_name TEXT NOT NULL CHECK (char_length(trim(short_name)) BETWEEN 1 AND 24),
  avatar_url TEXT NULL,
  default_color public.participant_color_token NOT NULL DEFAULT 'cobalt',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX idx_users_clerk_active
  ON public.users (clerk_user_id)
  WHERE deleted_at IS NULL;

CREATE TABLE public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  default_currency CHAR(3) NOT NULL DEFAULT 'EUR' CHECK (default_currency ~ '^[A-Z]{3}$'),
  locale TEXT NOT NULL DEFAULT 'es-ES',
  notify_room_activity BOOLEAN NOT NULL DEFAULT true,
  notify_participant_changes BOOLEAN NOT NULL DEFAULT true,
  notify_retention_warnings BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.user_statistics (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  rooms_hosted_count INTEGER NOT NULL DEFAULT 0 CHECK (rooms_hosted_count >= 0),
  rooms_participated_count INTEGER NOT NULL DEFAULT 0 CHECK (rooms_participated_count >= 0),
  rooms_finalized_count INTEGER NOT NULL DEFAULT 0 CHECK (rooms_finalized_count >= 0),
  tickets_shared_count INTEGER NOT NULL DEFAULT 0 CHECK (tickets_shared_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.user_currency_statistics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  finalized_rooms_count INTEGER NOT NULL DEFAULT 0 CHECK (finalized_rooms_count >= 0),
  cumulative_consumed_cents BIGINT NOT NULL DEFAULT 0 CHECK (cumulative_consumed_cents >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_currency_statistics_user_currency UNIQUE (user_id, currency)
);

-- ----------------------------------------------------------------------------
-- 3.2 Guest Identities & Sessions
-- ----------------------------------------------------------------------------

CREATE TABLE public.guest_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_auth_user_id UUID NULL UNIQUE,
  converted_to_user_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
  short_name TEXT NOT NULL CHECK (char_length(trim(short_name)) BETWEEN 1 AND 24),
  avatar_color public.participant_color_token NOT NULL DEFAULT 'teal',
  converted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_guest_identities_conversion_consistency CHECK (
    (converted_to_user_id IS NULL AND converted_at IS NULL) OR
    (converted_to_user_id IS NOT NULL AND converted_at IS NOT NULL)
  )
);

CREATE TABLE public.guest_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_identity_id UUID NOT NULL REFERENCES public.guest_identities(id) ON DELETE CASCADE,
  session_token_hash TEXT NOT NULL UNIQUE,
  recovery_token_hash TEXT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_guest_sessions_active
  ON public.guest_sessions (guest_identity_id, expires_at)
  WHERE revoked_at IS NULL;

-- ----------------------------------------------------------------------------
-- 3.3 Rooms, Access Secrets, Invitations, Participants & Identity Conflicts
-- ----------------------------------------------------------------------------

CREATE TABLE public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  room_code TEXT NOT NULL UNIQUE CHECK (room_code ~ '^[A-Z0-9-]{6,16}$'),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  description TEXT NULL CHECK (description IS NULL OR char_length(description) <= 500),
  status public.room_status NOT NULL DEFAULT 'abierta',
  currency CHAR(3) NOT NULL DEFAULT 'EUR' CHECK (currency ~ '^[A-Z]{3}$'),
  access_mode public.room_access_mode NOT NULL DEFAULT 'abierta',
  registration_requirement public.room_registration_requirement NOT NULL DEFAULT 'opcional',
  is_discoverable BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  retention_warning_sent_at TIMESTAMPTZ NULL,
  locked_at TIMESTAMPTZ NULL,
  finished_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_rooms_id_host UNIQUE (id, host_user_id),
  CONSTRAINT chk_rooms_locked_at_consistency CHECK (
    (status IN ('bloqueada', 'finalizada') AND locked_at IS NOT NULL) OR
    (status IN ('abierta', 'pendiente_revision') AND locked_at IS NULL)
  ),
  CONSTRAINT chk_rooms_finished_at_consistency CHECK (
    (status = 'finalizada' AND finished_at IS NOT NULL) OR
    (status <> 'finalizada' AND finished_at IS NULL)
  ),
  CONSTRAINT chk_rooms_invite_only_not_discoverable CHECK (
    access_mode <> 'solo_invitacion' OR is_discoverable = false
  )
);

CREATE INDEX idx_rooms_host
  ON public.rooms (host_user_id);

CREATE INDEX idx_rooms_purge_finished
  ON public.rooms (finished_at)
  WHERE status = 'finalizada';

CREATE INDEX idx_rooms_purge_inactive
  ON public.rooms (last_activity_at)
  WHERE status <> 'finalizada';

CREATE TABLE public.room_access_secrets (
  room_id UUID PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  pin_hash TEXT NOT NULL,
  failed_pin_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_pin_attempts >= 0),
  pin_locked_until TIMESTAMPTZ NULL,
  pin_updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.room_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  participant_kind public.participant_kind NOT NULL,
  user_id UUID NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  guest_identity_id UUID NULL REFERENCES public.guest_identities(id) ON DELETE RESTRICT,
  role public.participant_role NOT NULL DEFAULT 'participant',
  status public.participant_status NOT NULL DEFAULT 'active',
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
  short_name TEXT NOT NULL CHECK (char_length(trim(short_name)) BETWEEN 1 AND 24),
  color_token public.participant_color_token NOT NULL,
  avatar_url TEXT NULL,
  ticket_participation_scope public.ticket_participation_scope NOT NULL DEFAULT 'all_existing_and_future',
  ticket_scope_effective_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmation_status public.confirmation_status NOT NULL DEFAULT 'pending',
  confirmed_at TIMESTAMPTZ NULL,
  left_handling_strategy public.left_handling_strategy NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_room_participants_id_room UNIQUE (id, room_id),
  CONSTRAINT chk_rp_identity_and_authority CHECK (
    (participant_kind = 'registered' AND user_id IS NOT NULL AND guest_identity_id IS NULL) OR
    (participant_kind = 'guest' AND user_id IS NULL AND guest_identity_id IS NOT NULL AND role = 'participant') OR
    (participant_kind = 'managed' AND user_id IS NULL AND guest_identity_id IS NULL AND role = 'participant')
  ),
  CONSTRAINT chk_rp_left_at_consistency CHECK (
    (status = 'active' AND left_at IS NULL) OR
    (status IN ('left', 'removed') AND left_at IS NOT NULL)
  ),
  CONSTRAINT chk_rp_left_strategy_consistency CHECK (
    (status = 'active' AND left_handling_strategy IS NULL) OR
    (status IN ('left', 'removed') AND left_handling_strategy IS NOT NULL)
  ),
  CONSTRAINT chk_rp_confirmation_consistency CHECK (
    (confirmation_status = 'confirmed' AND confirmed_at IS NOT NULL) OR
    (confirmation_status = 'pending' AND confirmed_at IS NULL)
  )
);

CREATE UNIQUE INDEX uq_room_single_host
  ON public.room_participants (room_id)
  WHERE role = 'host' AND status = 'active';

CREATE UNIQUE INDEX uq_rp_room_user
  ON public.room_participants (room_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX uq_rp_room_guest
  ON public.room_participants (room_id, guest_identity_id)
  WHERE guest_identity_id IS NOT NULL;

CREATE INDEX idx_rp_user_active
  ON public.room_participants (user_id, room_id)
  WHERE status = 'active' AND user_id IS NOT NULL;

CREATE INDEX idx_rp_guest_active
  ON public.room_participants (guest_identity_id, room_id)
  WHERE status = 'active' AND guest_identity_id IS NOT NULL;

CREATE TABLE public.room_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  created_by_participant_id UUID NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  max_uses INTEGER NULL CHECK (max_uses IS NULL OR max_uses > 0),
  uses_count INTEGER NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  expires_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_room_invitations_creator_in_room
    FOREIGN KEY (created_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_room_invitations_uses_limit
    CHECK (max_uses IS NULL OR uses_count <= max_uses)
);

CREATE INDEX idx_room_invitations_room
  ON public.room_invitations (room_id);

CREATE TABLE public.room_identity_conflicts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  source_participant_id UUID NOT NULL,
  target_participant_id UUID NOT NULL,
  resolved_by_participant_id UUID NULL,
  conflict_reason TEXT NOT NULL CHECK (
    conflict_reason IN (
      'room_immutable',
      'eligibility_mismatch',
      'manual_allocations_conflict',
      'status_mismatch'
    )
  ),
  status public.conflict_status NOT NULL DEFAULT 'pending_host_review',
  resolution_action TEXT NULL,
  conflict_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ NULL,
  CONSTRAINT fk_ric_source_in_room
    FOREIGN KEY (source_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ric_target_in_room
    FOREIGN KEY (target_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ric_resolver_in_room
    FOREIGN KEY (resolved_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_ric_distinct_participants
    CHECK (source_participant_id <> target_participant_id)
);

CREATE INDEX idx_ric_room_status
  ON public.room_identity_conflicts (room_id, status);

-- ----------------------------------------------------------------------------
-- 3.4 Tickets, Eligibility, OCR & Revisions
-- ----------------------------------------------------------------------------

CREATE TABLE public.tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  created_by_participant_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  merchant_name TEXT NULL,
  ticket_date DATE NULL,
  status public.ticket_status NOT NULL DEFAULT 'active',
  photo_storage_path TEXT NULL,
  photo_mime_type TEXT NULL CHECK (
    photo_mime_type IS NULL OR
    photo_mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  ),
  photo_size_bytes BIGINT NULL CHECK (
    photo_size_bytes IS NULL OR
    (photo_size_bytes > 0 AND photo_size_bytes <= 15728640)
  ),
  photo_uploaded_at TIMESTAMPTZ NULL,
  photo_expires_at TIMESTAMPTZ NULL,
  photo_deleted_at TIMESTAMPTZ NULL,
  ocr_status public.ocr_status NOT NULL DEFAULT 'none',
  items_subtotal_cents BIGINT NOT NULL DEFAULT 0 CHECK (items_subtotal_cents >= 0),
  declared_total_cents BIGINT NULL CHECK (declared_total_cents IS NULL OR declared_total_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_tickets_id_room UNIQUE (id, room_id),
  CONSTRAINT fk_tickets_creator_in_room
    FOREIGN KEY (created_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_tickets_photo_consistency CHECK (
    (photo_storage_path IS NULL) = (photo_uploaded_at IS NULL) OR
    photo_deleted_at IS NOT NULL
  )
);

CREATE INDEX idx_tickets_room_created
  ON public.tickets (room_id, created_at);

CREATE INDEX idx_tickets_photo_expiry
  ON public.tickets (photo_expires_at)
  WHERE photo_storage_path IS NOT NULL AND photo_deleted_at IS NULL;

CREATE TABLE public.ticket_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL,
  participant_id UUID NOT NULL,
  is_eligible BOOLEAN NOT NULL DEFAULT true,
  inclusion_reason TEXT NOT NULL DEFAULT 'initial_scope' CHECK (
    inclusion_reason IN ('initial_scope', 'future_ticket_auto', 'host_override')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ticket_participants_ticket_participant UNIQUE (ticket_id, participant_id),
  CONSTRAINT fk_tp_ticket_in_room
    FOREIGN KEY (ticket_id, room_id)
    REFERENCES public.tickets(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_tp_participant_in_room
    FOREIGN KEY (participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_ticket_participants_room_participant
  ON public.ticket_participants (room_id, participant_id)
  WHERE is_eligible = true;

CREATE TABLE public.ticket_ocr_extractions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL,
  ocr_provider TEXT NOT NULL,
  ocr_raw_payload JSONB NULL,
  ai_model TEXT NULL,
  ai_structured_payload JSONB NULL,
  confidence_score NUMERIC(5, 4) NULL CHECK (
    confidence_score IS NULL OR (confidence_score >= 0 AND confidence_score <= 1)
  ),
  status public.ocr_status NOT NULL,
  error_message TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_toe_ticket_in_room
    FOREIGN KEY (ticket_id, room_id)
    REFERENCES public.tickets(id, room_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_toe_ticket_created
  ON public.ticket_ocr_extractions (ticket_id, created_at DESC);

CREATE TABLE public.ticket_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL,
  edited_by_participant_id UUID NOT NULL,
  change_summary TEXT NOT NULL,
  before_snapshot JSONB NOT NULL,
  after_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tr_ticket_in_room
    FOREIGN KEY (ticket_id, room_id)
    REFERENCES public.tickets(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_tr_editor_in_room
    FOREIGN KEY (edited_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_ticket_revisions_ticket_created
  ON public.ticket_revisions (ticket_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3.5 Ticket Items & Explicit Consumptions
-- ----------------------------------------------------------------------------

CREATE TABLE public.ticket_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 160),
  category TEXT NULL,
  note TEXT NULL CHECK (note IS NULL OR char_length(note) <= 300),
  unit_price_cents BIGINT NOT NULL CHECK (unit_price_cents >= 0),
  quantity NUMERIC(12, 4) NOT NULL CHECK (quantity > 0),
  unit_of_measure TEXT NOT NULL DEFAULT 'unit' CHECK (
    char_length(trim(unit_of_measure)) BETWEEN 1 AND 24
  ),
  gross_total_cents BIGINT NULL CHECK (gross_total_cents IS NULL OR gross_total_cents >= 0),
  line_discount_cents BIGINT NOT NULL DEFAULT 0 CHECK (line_discount_cents >= 0),
  total_price_cents BIGINT NOT NULL CHECK (total_price_cents >= 0),
  promo_label TEXT NULL CHECK (promo_label IS NULL OR char_length(promo_label) <= 60),
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ticket_items_id_room UNIQUE (id, room_id),
  CONSTRAINT uq_ticket_items_id_ticket UNIQUE (id, ticket_id),
  CONSTRAINT fk_ti_ticket_in_room
    FOREIGN KEY (ticket_id, room_id)
    REFERENCES public.tickets(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_ti_gross_discount_net CHECK (
    gross_total_cents IS NULL OR total_price_cents = gross_total_cents - line_discount_cents
  )
);

CREATE INDEX idx_ticket_items_order
  ON public.ticket_items (ticket_id, display_order, id);

CREATE TABLE public.item_consumptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL,
  ticket_item_id UUID NOT NULL,
  participant_id UUID NOT NULL,
  updated_by_participant_id UUID NOT NULL,
  quantity NUMERIC(12, 4) NOT NULL CHECK (quantity > 0),
  assignment_source public.consumption_source NOT NULL DEFAULT 'self_assigned',
  allocation_status public.consumption_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_item_consumptions_item_participant UNIQUE (ticket_item_id, participant_id),
  CONSTRAINT fk_ic_item_in_room
    FOREIGN KEY (ticket_item_id, room_id)
    REFERENCES public.ticket_items(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ic_item_in_ticket
    FOREIGN KEY (ticket_item_id, ticket_id)
    REFERENCES public.ticket_items(id, ticket_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ic_participant_in_room
    FOREIGN KEY (participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_ic_updater_in_room
    FOREIGN KEY (updated_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_ic_ticket_participant_eligible
    FOREIGN KEY (ticket_id, participant_id)
    REFERENCES public.ticket_participants(ticket_id, participant_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_consumptions_item
  ON public.item_consumptions (ticket_item_id);

CREATE INDEX idx_consumptions_participant
  ON public.item_consumptions (participant_id);

-- ----------------------------------------------------------------------------
-- 3.6 Manual Expenses & Additional Concepts
-- ----------------------------------------------------------------------------

CREATE TABLE public.manual_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ticket_id UUID NULL,
  created_by_participant_id UUID NOT NULL,
  concept TEXT NOT NULL CHECK (char_length(trim(concept)) BETWEEN 1 AND 160),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  expense_date DATE NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_manual_expenses_id_room UNIQUE (id, room_id),
  CONSTRAINT fk_me_ticket_in_room
    FOREIGN KEY (ticket_id, room_id)
    REFERENCES public.tickets(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_me_creator_in_room
    FOREIGN KEY (created_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_manual_expenses_room
  ON public.manual_expenses (room_id);

CREATE TABLE public.manual_expense_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  manual_expense_id UUID NOT NULL,
  participant_id UUID NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_mea_expense_participant UNIQUE (manual_expense_id, participant_id),
  CONSTRAINT fk_mea_expense_in_room
    FOREIGN KEY (manual_expense_id, room_id)
    REFERENCES public.manual_expenses(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_mea_participant_in_room
    FOREIGN KEY (participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_mea_participant
  ON public.manual_expense_allocations (participant_id);

CREATE TABLE public.additional_concepts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ticket_id UUID NULL,
  created_by_participant_id UUID NOT NULL,
  concept_type public.concept_type NOT NULL,
  label TEXT NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 120),
  input_mode public.concept_input_mode NOT NULL DEFAULT 'fixed_amount',
  percentage_value NUMERIC(7, 4) NULL CHECK (
    percentage_value IS NULL OR (percentage_value >= 0 AND percentage_value <= 100)
  ),
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  distribution_method public.concept_distribution_method NOT NULL DEFAULT 'proportional',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_additional_concepts_id_room UNIQUE (id, room_id),
  CONSTRAINT fk_ac_ticket_in_room
    FOREIGN KEY (ticket_id, room_id)
    REFERENCES public.tickets(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ac_creator_in_room
    FOREIGN KEY (created_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_ac_input_mode_percentage CHECK (
    (input_mode = 'fixed_amount' AND percentage_value IS NULL) OR
    (input_mode = 'percentage' AND percentage_value IS NOT NULL)
  )
);

CREATE INDEX idx_additional_concepts_room
  ON public.additional_concepts (room_id, ticket_id);

CREATE TABLE public.additional_concept_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  additional_concept_id UUID NOT NULL,
  participant_id UUID NOT NULL,
  base_amount_cents BIGINT NOT NULL CHECK (base_amount_cents >= 0),
  cent_adjustment_cents INTEGER NOT NULL DEFAULT 0 CHECK (cent_adjustment_cents BETWEEN -1 AND 1),
  final_allocated_cents BIGINT NOT NULL CHECK (final_allocated_cents >= 0),
  is_manual_override BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_aca_concept_participant UNIQUE (additional_concept_id, participant_id),
  CONSTRAINT fk_aca_concept_in_room
    FOREIGN KEY (additional_concept_id, room_id)
    REFERENCES public.additional_concepts(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_aca_participant_in_room
    FOREIGN KEY (participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_aca_final_sum CHECK (
    final_allocated_cents = base_amount_cents + cent_adjustment_cents
  )
);

CREATE INDEX idx_aca_participant
  ON public.additional_concept_allocations (participant_id);

-- ----------------------------------------------------------------------------
-- 3.7 Immutable Balance Snapshots on Finalization
-- ----------------------------------------------------------------------------

CREATE TABLE public.room_balance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL UNIQUE REFERENCES public.rooms(id) ON DELETE CASCADE,
  finalized_by_participant_id UUID NOT NULL,
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  room_grand_total_cents BIGINT NOT NULL CHECK (room_grand_total_cents >= 0),
  items_total_cents BIGINT NOT NULL CHECK (items_total_cents >= 0),
  manual_expenses_total_cents BIGINT NOT NULL CHECK (manual_expenses_total_cents >= 0),
  taxes_total_cents BIGINT NOT NULL CHECK (taxes_total_cents >= 0),
  tips_total_cents BIGINT NOT NULL CHECK (tips_total_cents >= 0),
  others_total_cents BIGINT NOT NULL CHECK (others_total_cents >= 0),
  discounts_total_cents BIGINT NOT NULL CHECK (discounts_total_cents >= 0),
  snapshot_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_rbs_id_room UNIQUE (id, room_id),
  CONSTRAINT fk_rbs_finalizer_in_room
    FOREIGN KEY (finalized_by_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_rbs_grand_total_equation CHECK (
    room_grand_total_cents =
      items_total_cents
      + manual_expenses_total_cents
      + taxes_total_cents
      + tips_total_cents
      + others_total_cents
      - discounts_total_cents
  )
);

CREATE TABLE public.participant_balance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL,
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL,
  participant_name_snapshot TEXT NOT NULL,
  participant_color_snapshot public.participant_color_token NOT NULL,
  explicit_items_cents BIGINT NOT NULL CHECK (explicit_items_cents >= 0),
  leftover_items_cents BIGINT NOT NULL CHECK (leftover_items_cents >= 0),
  manual_expenses_cents BIGINT NOT NULL CHECK (manual_expenses_cents >= 0),
  taxes_cents BIGINT NOT NULL CHECK (taxes_cents >= 0),
  tips_cents BIGINT NOT NULL CHECK (tips_cents >= 0),
  others_cents BIGINT NOT NULL CHECK (others_cents >= 0),
  discounts_cents BIGINT NOT NULL CHECK (discounts_cents >= 0),
  cent_adjustment_cents INTEGER NOT NULL DEFAULT 0,
  total_due_cents BIGINT NOT NULL CHECK (total_due_cents >= 0),
  breakdown_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_pbs_snapshot_participant UNIQUE (snapshot_id, participant_id),
  CONSTRAINT fk_pbs_snapshot_in_room
    FOREIGN KEY (snapshot_id, room_id)
    REFERENCES public.room_balance_snapshots(id, room_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_pbs_participant_in_room
    FOREIGN KEY (participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_pbs_total_due_equation CHECK (
    total_due_cents = GREATEST(
      0,
      explicit_items_cents
      + leftover_items_cents
      + manual_expenses_cents
      + taxes_cents
      + tips_cents
      + others_cents
      - discounts_cents
    )
  )
);

CREATE INDEX idx_pbs_room_participant
  ON public.participant_balance_snapshots (room_id, participant_id);

-- ----------------------------------------------------------------------------
-- 3.8 Room Events, Notifications & Storage Deletion Queue
-- ----------------------------------------------------------------------------

CREATE TABLE public.room_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  actor_participant_id UUID NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'guest', 'system')),
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_re_actor_in_room
    FOREIGN KEY (actor_participant_id, room_id)
    REFERENCES public.room_participants(id, room_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_room_events_room_time
  ON public.room_events (room_id, created_at DESC);

CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NULL REFERENCES public.users(id) ON DELETE CASCADE,
  recipient_guest_id UUID NULL REFERENCES public.guest_identities(id) ON DELETE CASCADE,
  room_id UUID NULL REFERENCES public.rooms(id) ON DELETE SET NULL,
  event_id UUID NULL REFERENCES public.room_events(id) ON DELETE SET NULL,
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_path TEXT NULL CHECK (action_path IS NULL OR action_path ~ '^/[A-Za-z0-9_/-]*$'),
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_notifications_single_recipient CHECK (
    num_nonnulls(recipient_user_id, recipient_guest_id) = 1
  )
);

CREATE INDEX idx_notifications_user_unread
  ON public.notifications (recipient_user_id, created_at DESC)
  WHERE recipient_user_id IS NOT NULL AND read_at IS NULL;

CREATE INDEX idx_notifications_guest_unread
  ON public.notifications (recipient_guest_id, created_at DESC)
  WHERE recipient_guest_id IS NOT NULL AND read_at IS NULL;

CREATE TABLE public.storage_deletion_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id TEXT NOT NULL DEFAULT 'ticket-photos',
  object_path TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (
    reason IN (
      'photo_30d_ttl',
      'room_90d_finished',
      'room_30d_inactive',
      'ticket_deleted',
      'photo_replaced'
    )
  ),
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  processed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_sdq_pending
  ON public.storage_deletion_queue (scheduled_for)
  WHERE processed_at IS NULL;
