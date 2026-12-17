-- ============================================================================
-- TicketShare — Migration 009: Clerk Identity Synchronization (JIT + Webhooks)
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Sections 3.1, 5.2)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Private Webhook Idempotency & Ordering State
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS private.clerk_webhook_events (
  svix_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  clerk_user_id TEXT NOT NULL CHECK (clerk_user_id ~ '^user_[A-Za-z0-9]+$'),
  clerk_event_ts_ms BIGINT NOT NULL CHECK (clerk_event_ts_ms >= 0),
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private.clerk_user_sync_state (
  clerk_user_id TEXT PRIMARY KEY CHECK (clerk_user_id ~ '^user_[A-Za-z0-9]+$'),
  last_event_ts_ms BIGINT NOT NULL CHECK (last_event_ts_ms >= 0),
  last_event_type TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE private.clerk_webhook_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.clerk_user_sync_state FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Private Transactional Upsert Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.upsert_clerk_user_record(
  p_clerk_user_id TEXT,
  p_email TEXT,
  p_display_name TEXT,
  p_short_name TEXT,
  p_avatar_url TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_deleted_at TIMESTAMPTZ;
  v_email TEXT;
  v_display_name TEXT;
  v_short_name TEXT;
  v_avatar_url TEXT;
BEGIN
  IF p_clerk_user_id IS NULL OR p_clerk_user_id !~ '^user_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'Invalid Clerk user identifier'
      USING ERRCODE = '22023';
  END IF;

  v_email := trim(COALESCE(p_email, ''));
  IF v_email = '' THEN
    RAISE EXCEPTION 'User email is required for synchronization'
      USING ERRCODE = '22023';
  END IF;

  v_display_name := left(trim(COALESCE(p_display_name, '')), 80);
  IF char_length(v_display_name) < 1 THEN
    RAISE EXCEPTION 'User display_name must be between 1 and 80 characters'
      USING ERRCODE = '22023';
  END IF;

  v_short_name := left(trim(COALESCE(p_short_name, '')), 24);
  IF char_length(v_short_name) < 1 THEN
    v_short_name := left(v_display_name, 24);
  END IF;

  v_avatar_url := NULLIF(trim(COALESCE(p_avatar_url, '')), '');

  INSERT INTO public.users (
    clerk_user_id,
    email,
    display_name,
    short_name,
    avatar_url
  )
  VALUES (
    p_clerk_user_id,
    v_email,
    v_display_name,
    v_short_name,
    v_avatar_url
  )
  ON CONFLICT (clerk_user_id) DO UPDATE
    SET email = EXCLUDED.email,
        display_name = EXCLUDED.display_name,
        short_name = EXCLUDED.short_name,
        avatar_url = EXCLUDED.avatar_url
  WHERE public.users.deleted_at IS NULL
  RETURNING id INTO v_user_id;

  IF v_user_id IS NULL THEN
    SELECT u.deleted_at
      INTO v_deleted_at
      FROM public.users u
     WHERE u.clerk_user_id = p_clerk_user_id;

    IF v_deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot synchronize deleted user account'
        USING ERRCODE = '42501';
    END IF;

    RAISE EXCEPTION 'Failed to synchronize user account'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.user_preferences (user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_statistics (user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION private.upsert_clerk_user_record(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. JIT Synchronization RPC (Authenticated Caller's Verified Clerk JWT Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_current_user(
  p_email TEXT,
  p_display_name TEXT,
  p_short_name TEXT,
  p_avatar_url TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB;
  v_sub TEXT;
  v_iss TEXT;
  v_is_anon BOOLEAN;
  v_expected_clerk_iss TEXT;
BEGIN
  v_claims := auth.jwt();
  IF v_claims IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  v_is_anon := COALESCE((v_claims ->> 'is_anonymous')::boolean, false);
  IF v_is_anon IS TRUE THEN
    RAISE EXCEPTION 'Guest sessions cannot register as internal users via JIT sync'
      USING ERRCODE = '42501';
  END IF;

  v_sub := v_claims ->> 'sub';
  v_iss := v_claims ->> 'iss';

  IF v_sub IS NULL OR v_sub !~ '^user_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'Invalid authenticated Clerk subject'
      USING ERRCODE = '42501';
  END IF;

  v_expected_clerk_iss := COALESCE(
    NULLIF(pg_catalog.current_setting('app.clerk_issuer', true), ''),
    (SELECT ac.clerk_issuer_url FROM private.auth_config ac WHERE ac.id = true)
  );

  IF v_expected_clerk_iss IS NULL OR v_iss IS DISTINCT FROM v_expected_clerk_iss THEN
    RAISE EXCEPTION 'Untrusted JWT issuer for Clerk synchronization'
      USING ERRCODE = '42501';
  END IF;

  RETURN private.upsert_clerk_user_record(
    v_sub,
    p_email,
    p_display_name,
    p_short_name,
    p_avatar_url
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_current_user(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_current_user(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Webhook Synchronization RPCs (Restricted Exclusively to service_role)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_clerk_user_from_webhook(
  p_svix_id TEXT,
  p_event_type TEXT,
  p_clerk_user_id TEXT,
  p_event_ts_ms BIGINT,
  p_email TEXT,
  p_display_name TEXT,
  p_short_name TEXT,
  p_avatar_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inserted_svix TEXT;
  v_last_ts_ms BIGINT;
  v_user_id UUID;
BEGIN
  IF p_svix_id IS NULL OR trim(p_svix_id) = '' THEN
    RAISE EXCEPTION 'svix_id is required'
      USING ERRCODE = '22023';
  END IF;

  IF p_event_type NOT IN ('user.created', 'user.updated') THEN
    RAISE EXCEPTION 'Unsupported webhook event type for user upsert: %', p_event_type
      USING ERRCODE = '22023';
  END IF;

  IF p_event_ts_ms IS NULL OR p_event_ts_ms < 0 THEN
    RAISE EXCEPTION 'Valid event timestamp is required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO private.clerk_webhook_events (
    svix_id,
    event_type,
    clerk_user_id,
    clerk_event_ts_ms
  )
  VALUES (
    p_svix_id,
    p_event_type,
    p_clerk_user_id,
    p_event_ts_ms
  )
  ON CONFLICT (svix_id) DO NOTHING
  RETURNING svix_id INTO v_inserted_svix;

  IF v_inserted_svix IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'duplicate',
      'applied', false
    );
  END IF;

  SELECT s.last_event_ts_ms
    INTO v_last_ts_ms
    FROM private.clerk_user_sync_state s
   WHERE s.clerk_user_id = p_clerk_user_id
   FOR UPDATE;

  IF FOUND AND p_event_ts_ms < v_last_ts_ms THEN
    RETURN jsonb_build_object(
      'status', 'stale_ignored',
      'applied', false
    );
  END IF;

  INSERT INTO private.clerk_user_sync_state (
    clerk_user_id,
    last_event_ts_ms,
    last_event_type,
    updated_at
  )
  VALUES (
    p_clerk_user_id,
    p_event_ts_ms,
    p_event_type,
    now()
  )
  ON CONFLICT (clerk_user_id) DO UPDATE
    SET last_event_ts_ms = EXCLUDED.last_event_ts_ms,
        last_event_type = EXCLUDED.last_event_type,
        updated_at = now();

  v_user_id := private.upsert_clerk_user_record(
    p_clerk_user_id,
    p_email,
    p_display_name,
    p_short_name,
    p_avatar_url
  );

  RETURN jsonb_build_object(
    'status', 'synced',
    'applied', true,
    'user_id', v_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_clerk_user_from_webhook(TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_clerk_user_from_webhook(TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;

CREATE OR REPLACE FUNCTION public.delete_clerk_user_from_webhook(
  p_svix_id TEXT,
  p_clerk_user_id TEXT,
  p_event_ts_ms BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inserted_svix TEXT;
  v_last_ts_ms BIGINT;
  v_user_id UUID;
BEGIN
  IF p_svix_id IS NULL OR trim(p_svix_id) = '' THEN
    RAISE EXCEPTION 'svix_id is required'
      USING ERRCODE = '22023';
  END IF;

  IF p_clerk_user_id IS NULL OR p_clerk_user_id !~ '^user_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'Invalid Clerk user identifier'
      USING ERRCODE = '22023';
  END IF;

  IF p_event_ts_ms IS NULL OR p_event_ts_ms < 0 THEN
    RAISE EXCEPTION 'Valid event timestamp is required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO private.clerk_webhook_events (
    svix_id,
    event_type,
    clerk_user_id,
    clerk_event_ts_ms
  )
  VALUES (
    p_svix_id,
    'user.deleted',
    p_clerk_user_id,
    p_event_ts_ms
  )
  ON CONFLICT (svix_id) DO NOTHING
  RETURNING svix_id INTO v_inserted_svix;

  IF v_inserted_svix IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'duplicate',
      'applied', false
    );
  END IF;

  SELECT s.last_event_ts_ms
    INTO v_last_ts_ms
    FROM private.clerk_user_sync_state s
   WHERE s.clerk_user_id = p_clerk_user_id
   FOR UPDATE;

  IF FOUND AND p_event_ts_ms < v_last_ts_ms THEN
    RETURN jsonb_build_object(
      'status', 'stale_ignored',
      'applied', false
    );
  END IF;

  INSERT INTO private.clerk_user_sync_state (
    clerk_user_id,
    last_event_ts_ms,
    last_event_type,
    updated_at
  )
  VALUES (
    p_clerk_user_id,
    p_event_ts_ms,
    'user.deleted',
    now()
  )
  ON CONFLICT (clerk_user_id) DO UPDATE
    SET last_event_ts_ms = EXCLUDED.last_event_ts_ms,
        last_event_type = EXCLUDED.last_event_type,
        updated_at = now();

  UPDATE public.users
     SET deleted_at = COALESCE(deleted_at, now())
   WHERE clerk_user_id = p_clerk_user_id
     AND deleted_at IS NULL
  RETURNING id INTO v_user_id;

  RETURN jsonb_build_object(
    'status', 'deleted',
    'applied', v_user_id IS NOT NULL,
    'user_id', v_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_clerk_user_from_webhook(TEXT, TEXT, BIGINT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_clerk_user_from_webhook(TEXT, TEXT, BIGINT)
  TO service_role;
