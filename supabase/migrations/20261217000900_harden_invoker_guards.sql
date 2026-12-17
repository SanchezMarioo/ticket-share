-- ============================================================================
-- TicketShare - Phase 15 Security Hardening: SECURITY INVOKER Guards
-- ============================================================================
-- Ensures `CURRENT_USER` inside row-level guard triggers reflects the true
-- caller role (`authenticated`/`anon` for direct table DML vs `postgres`
-- when invoked from trusted `SECURITY DEFINER` RPCs).
-- ============================================================================

CREATE OR REPLACE FUNCTION private.guard_room_lifecycle_and_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF CURRENT_USER IN ('authenticated', 'anon') AND OLD.status = 'finalizada' THEN
      RAISE EXCEPTION 'Finalized room cannot be deleted by client'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'finalizada' THEN
      IF CURRENT_USER NOT IN ('authenticated', 'anon')
         AND NEW.retention_warning_sent_at IS DISTINCT FROM OLD.retention_warning_sent_at
         AND NEW.status = OLD.status
         AND NEW.name = OLD.name
         AND NEW.currency = OLD.currency
         AND NEW.host_user_id = OLD.host_user_id
         AND NEW.finished_at IS NOT DISTINCT FROM OLD.finished_at
         AND NEW.locked_at IS NOT DISTINCT FROM OLD.locked_at THEN
        RETURN NEW;
      END IF;

      RAISE EXCEPTION 'Finalized room is immutable and cannot be reopened or modified'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF CURRENT_USER IN ('authenticated', 'anon') AND NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (
        OLD.status IN ('abierta', 'pendiente_revision')
        AND NEW.status IN ('abierta', 'pendiente_revision')
      ) THEN
        RAISE EXCEPTION 'Room status transitions to/from bloqueada or finalizada must use transactional RPCs'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_room_lifecycle_and_immutability() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.guard_room_participants_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_is_host BOOLEAN;
BEGIN
  IF CURRENT_USER NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NOT private.is_room_mutable(OLD.room_id) THEN
    RAISE EXCEPTION 'Room % is immutable and participants cannot be modified', OLD.room_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.room_id IS DISTINCT FROM OLD.room_id
     OR NEW.participant_kind IS DISTINCT FROM OLD.participant_kind
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.guest_identity_id IS DISTINCT FROM OLD.guest_identity_id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
     OR NEW.left_at IS DISTINCT FROM OLD.left_at
     OR NEW.left_handling_strategy IS DISTINCT FROM OLD.left_handling_strategy
     OR NEW.ticket_participation_scope IS DISTINCT FROM OLD.ticket_participation_scope
     OR NEW.ticket_scope_effective_from IS DISTINCT FROM OLD.ticket_scope_effective_from
     OR NEW.confirmation_invalidated_at IS DISTINCT FROM OLD.confirmation_invalidated_at THEN
    RAISE EXCEPTION 'Protected participant fields cannot be modified directly'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_is_host := private.is_room_host(OLD.room_id);

  IF OLD.id = private.current_participant_id(OLD.room_id) THEN
    IF NEW.confirmation_status IS DISTINCT FROM OLD.confirmation_status
       OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN
      RAISE EXCEPTION 'Use update_own_confirmation RPC to change confirmation status'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF NEW.display_name IS DISTINCT FROM OLD.display_name
       OR NEW.short_name IS DISTINCT FROM OLD.short_name
       OR NEW.color_token IS DISTINCT FROM OLD.color_token
       OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url THEN
      RAISE EXCEPTION 'Participants cannot alter profile snapshot columns via direct room_participants update'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;

  IF v_is_host THEN
    IF OLD.participant_kind <> 'managed' OR OLD.status <> 'active' THEN
      RAISE EXCEPTION 'Host can only directly edit active managed participants'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF NEW.confirmation_status IS DISTINCT FROM OLD.confirmation_status
       OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN
      RAISE EXCEPTION 'Use update_managed_participant_confirmation to change managed confirmation'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized participant update'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

REVOKE ALL ON FUNCTION private.guard_room_participants_update() FROM PUBLIC, anon, authenticated;
