-- ============================================================================
-- TicketShare — Migration 003: Private Security Helpers & Auth Config
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Section 5.2)
-- ============================================================================

CREATE TABLE IF NOT EXISTS private.auth_config (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  clerk_issuer_url TEXT NULL,
  supabase_auth_issuer_suffix TEXT NOT NULL DEFAULT '/auth/v1',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE private.auth_config FROM PUBLIC, anon, authenticated;

INSERT INTO private.auth_config (id, clerk_issuer_url)
VALUES (true, NULL)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- Identity Resolution Helpers (Strict JWT iss + is_anonymous + sub checks)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.current_app_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB;
  v_sub TEXT;
  v_iss TEXT;
  v_is_anon BOOLEAN;
  v_expected_clerk_iss TEXT;
  v_user_id UUID;
BEGIN
  v_claims := auth.jwt();
  IF v_claims IS NULL THEN
    RETURN NULL;
  END IF;

  v_sub := v_claims ->> 'sub';
  v_iss := v_claims ->> 'iss';
  v_is_anon := COALESCE((v_claims ->> 'is_anonymous')::boolean, false);

  IF v_is_anon IS TRUE THEN
    RETURN NULL;
  END IF;

  IF v_sub IS NULL OR v_sub !~ '^user_[A-Za-z0-9]+$' THEN
    RETURN NULL;
  END IF;

  v_expected_clerk_iss := COALESCE(
    NULLIF(pg_catalog.current_setting('app.clerk_issuer', true), ''),
    (SELECT ac.clerk_issuer_url FROM private.auth_config ac WHERE ac.id = true)
  );

  IF v_expected_clerk_iss IS NULL OR v_iss IS DISTINCT FROM v_expected_clerk_iss THEN
    RETURN NULL;
  END IF;

  SELECT u.id
    INTO v_user_id
    FROM public.users u
   WHERE u.clerk_user_id = v_sub
     AND u.deleted_at IS NULL
   LIMIT 1;

  RETURN v_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.current_guest_identity_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB;
  v_sub TEXT;
  v_iss TEXT;
  v_is_anon BOOLEAN;
  v_iss_suffix TEXT;
  v_guest_id UUID;
BEGIN
  v_claims := auth.jwt();
  IF v_claims IS NULL THEN
    RETURN NULL;
  END IF;

  v_sub := v_claims ->> 'sub';
  v_iss := v_claims ->> 'iss';
  v_is_anon := COALESCE((v_claims ->> 'is_anonymous')::boolean, false);

  IF v_is_anon IS NOT TRUE THEN
    RETURN NULL;
  END IF;

  IF v_sub IS NULL OR v_sub !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NULL;
  END IF;

  SELECT ac.supabase_auth_issuer_suffix
    INTO v_iss_suffix
    FROM private.auth_config ac
   WHERE ac.id = true;

  IF v_iss IS NULL OR right(v_iss, char_length(COALESCE(v_iss_suffix, '/auth/v1'))) <> COALESCE(v_iss_suffix, '/auth/v1') THEN
    RETURN NULL;
  END IF;

  SELECT gi.id
    INTO v_guest_id
    FROM public.guest_identities gi
   WHERE gi.supabase_auth_user_id = v_sub::uuid
     AND gi.converted_to_user_id IS NULL
   LIMIT 1;

  RETURN v_guest_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- Room & Ticket Authorization Helpers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.current_participant_id(p_room_id UUID)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_guest_id UUID;
  v_participant_id UUID;
BEGIN
  IF p_room_id IS NULL THEN
    RETURN NULL;
  END IF;

  v_user_id := private.current_app_user_id();
  IF v_user_id IS NOT NULL THEN
    SELECT rp.id
      INTO v_participant_id
      FROM public.room_participants rp
     WHERE rp.room_id = p_room_id
       AND rp.participant_kind = 'registered'
       AND rp.user_id = v_user_id
       AND rp.status = 'active'
     LIMIT 1;
    RETURN v_participant_id;
  END IF;

  v_guest_id := private.current_guest_identity_id();
  IF v_guest_id IS NOT NULL THEN
    SELECT rp.id
      INTO v_participant_id
      FROM public.room_participants rp
     WHERE rp.room_id = p_room_id
       AND rp.participant_kind = 'guest'
       AND rp.guest_identity_id = v_guest_id
       AND rp.status = 'active'
     LIMIT 1;
    RETURN v_participant_id;
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION private.is_room_member(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.current_participant_id(p_room_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION private.is_room_host(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.rooms r
      JOIN public.room_participants rp
        ON rp.room_id = r.id
       AND rp.user_id = r.host_user_id
       AND rp.participant_kind = 'registered'
       AND rp.role = 'host'
       AND rp.status = 'active'
     WHERE r.id = p_room_id
       AND r.host_user_id = private.current_app_user_id()
  );
$$;

CREATE OR REPLACE FUNCTION private.is_room_mutable(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.rooms r
     WHERE r.id = p_room_id
       AND r.status IN ('abierta', 'pendiente_revision')
  );
$$;

CREATE OR REPLACE FUNCTION private.is_ticket_eligible(p_ticket_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_guest_id UUID;
BEGIN
  IF p_ticket_id IS NULL THEN
    RETURN false;
  END IF;

  v_user_id := private.current_app_user_id();
  IF v_user_id IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
        FROM public.ticket_participants tp
        JOIN public.room_participants rp
          ON rp.id = tp.participant_id
         AND rp.room_id = tp.room_id
       WHERE tp.ticket_id = p_ticket_id
         AND tp.is_eligible = true
         AND rp.status = 'active'
         AND rp.participant_kind = 'registered'
         AND rp.user_id = v_user_id
    );
  END IF;

  v_guest_id := private.current_guest_identity_id();
  IF v_guest_id IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
        FROM public.ticket_participants tp
        JOIN public.room_participants rp
          ON rp.id = tp.participant_id
         AND rp.room_id = tp.room_id
       WHERE tp.ticket_id = p_ticket_id
         AND tp.is_eligible = true
         AND rp.status = 'active'
         AND rp.participant_kind = 'guest'
         AND rp.guest_identity_id = v_guest_id
    );
  END IF;

  RETURN false;
END;
$$;

-- Revoke direct RPC execution from all unprivileged roles
REVOKE ALL ON FUNCTION private.current_app_user_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.current_guest_identity_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.current_participant_id(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_room_member(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_room_host(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_room_mutable(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_ticket_eligible(UUID) FROM PUBLIC, anon, authenticated;
