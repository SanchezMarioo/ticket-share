-- ============================================================================
-- TicketShare — Migration 001: Schemas, Extensions & Domain Enums
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Section 2)
-- ============================================================================

-- Private schema for internal RLS helpers and auth config (NOT exposed to PostgREST)
CREATE SCHEMA IF NOT EXISTS private;

REVOKE ALL ON SCHEMA private FROM PUBLIC;
REVOKE ALL ON SCHEMA private FROM anon;
REVOKE ALL ON SCHEMA private FROM authenticated;
GRANT USAGE ON SCHEMA private TO postgres, service_role;

-- Extensions required by the architecture
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- Domain Enumerations (18 types)
-- ----------------------------------------------------------------------------

CREATE TYPE public.participant_color_token AS ENUM (
  'teal',
  'cobalt',
  'ochre',
  'plum',
  'rose',
  'cyan',
  'olive',
  'indigo'
);

CREATE TYPE public.room_status AS ENUM (
  'abierta',
  'pendiente_revision',
  'bloqueada',
  'finalizada'
);

CREATE TYPE public.room_access_mode AS ENUM (
  'abierta',
  'por_codigo',
  'solo_invitacion'
);

CREATE TYPE public.room_registration_requirement AS ENUM (
  'opcional',
  'obligatorio'
);

CREATE TYPE public.participant_kind AS ENUM (
  'registered',
  'guest',
  'managed'
);

CREATE TYPE public.participant_role AS ENUM (
  'host',
  'participant'
);

CREATE TYPE public.participant_status AS ENUM (
  'active',
  'left',
  'removed'
);

CREATE TYPE public.ticket_participation_scope AS ENUM (
  'all_existing_and_future',
  'future_only'
);

CREATE TYPE public.confirmation_status AS ENUM (
  'pending',
  'confirmed'
);

CREATE TYPE public.left_handling_strategy AS ENUM (
  'keep_consumptions',
  'release_consumptions',
  'redistribute_remaining'
);

CREATE TYPE public.conflict_status AS ENUM (
  'pending_host_review',
  'merged',
  'kept_separate',
  'rejected'
);

CREATE TYPE public.ticket_status AS ENUM (
  'draft',
  'ocr_processing',
  'active',
  'ready',
  'locked'
);

CREATE TYPE public.ocr_status AS ENUM (
  'none',
  'pending',
  'completed',
  'failed'
);

CREATE TYPE public.consumption_source AS ENUM (
  'self_assigned',
  'host_assigned'
);

CREATE TYPE public.consumption_status AS ENUM (
  'active',
  'frozen'
);

CREATE TYPE public.concept_type AS ENUM (
  'tax',
  'discount',
  'tip',
  'other'
);

CREATE TYPE public.concept_input_mode AS ENUM (
  'fixed_amount',
  'percentage'
);

CREATE TYPE public.concept_distribution_method AS ENUM (
  'proportional',
  'equal',
  'manual'
);
