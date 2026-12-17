import type { ParticipantColorToken } from "@/features/profile/schemas/profile.schema";
import type {
  ConfirmationStatus,
  LeftHandlingStrategy,
  ParticipantKind,
  ParticipantRole,
  ParticipantStatus,
  TicketParticipationScope,
} from "@/features/participants/types/participant";

export type RoomStatus = "abierta" | "pendiente_revision" | "bloqueada" | "finalizada";

export type RoomAccessMode = "abierta" | "por_codigo" | "solo_invitacion";

export type RoomRegistrationRequirement = "opcional" | "obligatorio";

export interface RoomDomainEntity {
  id: string;
  hostUserId: string;
  roomCode: string;
  name: string;
  description?: string | null;
  status: RoomStatus;
  /** ISO 4217 3-letter currency code (single currency per room; no FX conversion). */
  currency: string;
  accessMode: RoomAccessMode;
  registrationRequirement: RoomRegistrationRequirement;
  isDiscoverable: boolean;
}

export interface RoomDetailRecord extends RoomDomainEntity {
  description: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  lockedAt: string | null;
  finishedAt: string | null;
}

export type RoomInvitationStatus = "active" | "revoked" | "expired" | "exhausted";

export interface RoomInvitationSummary {
  id: string;
  roomId: string;
  createdByParticipantId: string;
  maxUses: number | null;
  usesCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: RoomInvitationStatus;
}

export interface CreatedRoomInvitation {
  invitation: RoomInvitationSummary;
  plaintextToken: string;
}

export interface RoomParticipantSummary {
  id: string;
  roomId: string;
  participantKind: ParticipantKind;
  userId: string | null;
  guestIdentityId: string | null;
  role: ParticipantRole;
  status: ParticipantStatus;
  displayName: string;
  shortName: string;
  initials: string;
  colorToken: ParticipantColorToken;
  avatarUrl: string | null;
  ticketParticipationScope: TicketParticipationScope;
  confirmationStatus: ConfirmationStatus;
  confirmedAt: string | null;
  confirmationInvalidatedAt?: string | null;
  leftHandlingStrategy: LeftHandlingStrategy | null;
  joinedAt: string;
  leftAt: string | null;
  isCurrentUser: boolean;
}

export interface RoomEventEntry {
  id: string;
  roomId: string;
  actorParticipantId: string | null;
  actorType: "user" | "guest" | "system";
  actorName: string;
  actorShortName: string;
  actorInitials: string;
  actorColor: ParticipantColorToken;
  actorAvatarUrl: string | null;
  eventType: string;
  actionText: string;
  createdAt: string;
}

export interface RoomDetailData {
  room: RoomDetailRecord;
  currentParticipant: RoomParticipantSummary;
  hostParticipant: RoomParticipantSummary | null;
  participants: RoomParticipantSummary[];
  invitations: RoomInvitationSummary[];
  recentEvents: RoomEventEntry[];
  pendingIdentityConflictsCount: number;
}

export type ResolveRoomEntryResult =
  | {
      resolved: true;
      roomId: string;
      accessMode: RoomAccessMode;
      registrationRequirement: RoomRegistrationRequirement;
      requiresPin: boolean;
      alreadyMember: boolean;
      isImmutable: boolean;
    }
  | {
      resolved: false;
      reason:
        "not_available" | "invitation_revoked" | "invitation_expired" | "invitation_exhausted";
    };

export type JoinRoomFlowResult =
  | { status: "joined"; roomId: string; alreadyMember: boolean }
  | { status: "pin_required" }
  | { status: "pin_invalid"; failedAttempts?: number }
  | { status: "pin_locked"; lockedUntil?: string | null };

export interface PublicRoomEntryResolved {
  resolved: true;
  accessMode: RoomAccessMode;
  registrationRequirement: RoomRegistrationRequirement;
  requiresPin: boolean;
  isImmutable: boolean;
}

export type GuestJoinFlowResult =
  | { status: "joined"; roomId: string; alreadyMember: boolean }
  | { status: "pin_invalid"; failedAttempts?: number }
  | { status: "pin_locked"; lockedUntil?: string | null };

/**
 * Checks Rule 15: locked and finalized rooms do not accept operational edits.
 */
export function isRoomMutableStatus(status: RoomStatus): boolean {
  return status === "abierta" || status === "pendiente_revision";
}

/**
 * Checks Decision 2.5: host transfer is permitted in all statuses except `finalizada`.
 */
export function isHostTransferAllowedStatus(status: RoomStatus): boolean {
  return status !== "finalizada";
}
