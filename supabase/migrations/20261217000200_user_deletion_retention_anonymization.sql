-- ============================================================================
-- TicketShare — Migration 010: 30-Day Retention & Anonymization for Deleted Users
-- Reference: docs/DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md (Section 3.1)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Anonymization Tracking Column & Partial Index on public.users
-- ----------------------------------------------------------------------------

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.users'::regclass
      AND conname = 'users_anonymized_after_deleted_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_anonymized_after_deleted_check
      CHECK (anonymized_at IS NULL OR deleted_at IS NOT NULL);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_users_pending_anonymization
  ON public.users (deleted_at)
  WHERE deleted_at IS NOT NULL AND anonymized_at IS NULL;

-- Ensure authenticated role never has UPDATE on anonymized_at or deleted_at
REVOKE UPDATE ON public.users FROM authenticated;
GRANT UPDATE (display_name, short_name, avatar_url, default_color) ON public.users TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Private Anonymization Function (30 Calendar Days Retention)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.anonymize_expired_deleted_users(
  p_batch_limit INTEGER DEFAULT 500
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit INTEGER;
  v_anonymized_count INTEGER := 0;
BEGIN
  v_limit := GREATEST(COALESCE(p_batch_limit, 500), 1);

  WITH candidates AS (
    SELECT u.id
      FROM public.users u
     WHERE u.deleted_at IS NOT NULL
       AND u.anonymized_at IS NULL
       AND u.deleted_at <= now() - interval '30 days'
     ORDER BY u.deleted_at ASC
     LIMIT v_limit
       FOR UPDATE OF u SKIP LOCKED
  ),
  updated AS (
    UPDATE public.users u
       SET email = 'deleted-' || u.id::text || '@anonymized.invalid',
           display_name = 'Usuario eliminado',
           short_name = 'Eliminado',
           avatar_url = NULL,
           anonymized_at = now()
      FROM candidates c
     WHERE u.id = c.id
       AND u.deleted_at IS NOT NULL
       AND u.anonymized_at IS NULL
    RETURNING u.id
  )
  SELECT count(*)::integer
    INTO v_anonymized_count
    FROM updated;

  RETURN v_anonymized_count;
END;
$$;

REVOKE ALL ON FUNCTION private.anonymize_expired_deleted_users(INTEGER)
  FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Automatic Daily Execution via pg_cron
-- ----------------------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule(
  'ticketshare-anonymize-deleted-users',
  '15 3 * * *',
  $$SELECT private.anonymize_expired_deleted_users();$$
);
