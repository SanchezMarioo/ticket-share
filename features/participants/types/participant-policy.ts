import type { LeftHandlingStrategy } from "@/features/consumptions/types/consumption";
import type { RoomStatus } from "@/features/rooms/types/room-domain";

export type ConfirmationStatus = "pending" | "confirmed";

export type ParticipantKind = "registered" | "guest" | "managed";

export type ParticipantRole = "host" | "participant";

export type ParticipantStatus = "active" | "left" | "removed";

export type TicketParticipationScope = "all_existing_and_future" | "future_only";

export type ParticipantColorToken =
  "teal" | "cobalt" | "ochre" | "plum" | "rose" | "cyan" | "olive" | "indigo";

export interface RoomParticipantEntity {
  id: string;
  roomId: string;
  kind: ParticipantKind;
  userId?: string | null;
  guestIdentityId?: string | null;
  role: ParticipantRole;
  status: ParticipantStatus;
  displayName: string;
  shortName: string;
  colorToken: ParticipantColorToken;
  ticketParticipationScope: TicketParticipationScope;
  confirmationStatus: ConfirmationStatus;
  leftHandlingStrategy?: LeftHandlingStrategy | null;
}

/**
 * Pending decision policy: configures whether host role transfer is permitted
 * and which participant kinds/statuses are eligible targets.
 */
export interface HostTransferPolicy {
  mode: "disabled" | "registered_active_only";
}

/**
 * Pending decision policy: configures how identity conversion conflicts may be resolved
 * when a room is already locked (`bloqueada`) or finalized (`finalizada`).
 */
export interface ClosedRoomConflictPolicy {
  onLockedRoom: "deny" | "identity_audit_only" | "allow_host_recalculation";
  onFinalizedRoom: "deny" | "identity_audit_only";
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  financialMutationAllowed: boolean;
  reason?: string;
}

/**
 * Pure evaluator for host role transfer under an explicit configurable `HostTransferPolicy`.
 */
export function evaluateHostTransfer(params: {
  roomStatus: RoomStatus;
  currentHost: RoomParticipantEntity;
  targetParticipant: RoomParticipantEntity;
  policy: HostTransferPolicy;
}): PolicyEvaluationResult {
  const { roomStatus, currentHost, targetParticipant, policy } = params;

  if (policy.mode === "disabled") {
    return {
      allowed: false,
      financialMutationAllowed: false,
      reason: "La transferencia de anfitrión está deshabilitada por configuración de dominio.",
    };
  }

  if (roomStatus === "bloqueada" || roomStatus === "finalizada") {
    return {
      allowed: false,
      financialMutationAllowed: false,
      reason: "No se puede transferir el rol de anfitrión en una sala bloqueada o finalizada.",
    };
  }

  if (currentHost.role !== "host" || currentHost.status !== "active") {
    return {
      allowed: false,
      financialMutationAllowed: false,
      reason: "El emisor no es un anfitrión activo de la sala.",
    };
  }

  if (targetParticipant.roomId !== currentHost.roomId) {
    return {
      allowed: false,
      financialMutationAllowed: false,
      reason: "El destinatario pertenece a otra sala.",
    };
  }

  if (targetParticipant.kind !== "registered" || targetParticipant.status !== "active") {
    return {
      allowed: false,
      financialMutationAllowed: false,
      reason:
        "El rol de anfitrión solo puede transferirse a un participante activo con cuenta registrada.",
    };
  }

  if (targetParticipant.id === currentHost.id) {
    return {
      allowed: false,
      financialMutationAllowed: false,
      reason: "El participante destino ya es el anfitrión actual.",
    };
  }

  return {
    allowed: true,
    financialMutationAllowed: false,
  };
}

/**
 * Pure evaluator for identity conflict resolution in locked or finalized rooms
 * under a configurable `ClosedRoomConflictPolicy`.
 */
export function evaluateClosedRoomConflictResolution(params: {
  roomStatus: RoomStatus;
  policy: ClosedRoomConflictPolicy;
}): PolicyEvaluationResult {
  const { roomStatus, policy } = params;

  if (roomStatus === "abierta" || roomStatus === "pendiente_revision") {
    return {
      allowed: true,
      financialMutationAllowed: true,
    };
  }

  if (roomStatus === "bloqueada") {
    if (policy.onLockedRoom === "deny") {
      return {
        allowed: false,
        financialMutationAllowed: false,
        reason: "La política actual impide resolver conflictos mientras la sala está bloqueada.",
      };
    }

    return {
      allowed: true,
      financialMutationAllowed: policy.onLockedRoom === "allow_host_recalculation",
    };
  }

  // `finalizada`
  if (policy.onFinalizedRoom === "deny") {
    return {
      allowed: false,
      financialMutationAllowed: false,
      reason: "La política actual impide resolver conflictos en salas finalizadas.",
    };
  }

  return {
    allowed: true,
    financialMutationAllowed: false,
  };
}
