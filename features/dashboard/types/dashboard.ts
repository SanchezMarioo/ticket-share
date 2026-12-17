import type { ParticipantColorToken } from "@/features/profile/schemas/profile.schema";
import type {
  RoomAccessMode,
  RoomRegistrationRequirement,
  RoomStatus,
} from "@/features/rooms/types/room-domain";

export type ParticipantKind = "registered" | "guest" | "managed";
export type ParticipantRole = "host" | "participant";
export type ParticipantStatus = "active" | "left" | "removed";
export type ConfirmationStatus = "pending" | "confirmed";

export interface DashboardUserIdentity {
  id: string;
  displayName: string;
  shortName: string;
  avatarUrl: string | null;
  defaultColor: ParticipantColorToken;
}

export interface DashboardCurrencyStatistic {
  currency: string;
  finalizedRoomsCount: number;
  cumulativeConsumedCents: number;
}

export interface DashboardPersonalSummary {
  currentRoomsTotalCount: number;
  currentHostedRoomsCount: number;
  currentParticipatingOnlyRoomsCount: number;
  currentActiveRoomsCount: number;
  currentOpenRoomsCount: number;
  currentPendingReviewRoomsCount: number;
  currentLockedRoomsCount: number;
  currentFinalizedRoomsCount: number;
  historicalHostedRoomsCount: number;
  historicalParticipatedRoomsCount: number;
  historicalFinalizedRoomsCount: number;
  historicalTicketsSharedCount: number;
  currencyStatistics: DashboardCurrencyStatistic[];
}

export interface DashboardRoomParticipant {
  id: string;
  displayName: string;
  shortName: string;
  initials: string;
  color: ParticipantColorToken;
  avatarUrl: string | null;
  participantKind: ParticipantKind;
  role: ParticipantRole;
  confirmationStatus: ConfirmationStatus;
  isCurrentUser: boolean;
}

export interface DashboardFinalSnapshotSummary {
  roomGrandTotalCents: number;
  myTotalDueCents: number | null;
}

export interface DashboardRoomSummary {
  id: string;
  roomCode: string;
  name: string;
  description: string | null;
  status: RoomStatus;
  currency: string;
  accessMode: RoomAccessMode;
  registrationRequirement: RoomRegistrationRequirement;
  currentUserRole: ParticipantRole;
  isCurrentHost: boolean;
  currentUserConfirmationStatus: ConfirmationStatus;
  activeParticipants: DashboardRoomParticipant[];
  activeParticipantsCount: number;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  finishedAt: string | null;
  finalSnapshot: DashboardFinalSnapshotSummary | null;
}

export interface DashboardActivityItem {
  id: string;
  roomId: string;
  roomName: string;
  roomCode: string;
  eventType: string;
  actorType: "user" | "guest" | "system";
  actorName: string;
  actorShortName: string;
  actorInitials: string;
  actorColor: ParticipantColorToken;
  actorAvatarUrl: string | null;
  actionText: string;
  createdAt: string;
}

export interface DashboardData {
  user: DashboardUserIdentity;
  summary: DashboardPersonalSummary;
  rooms: DashboardRoomSummary[];
  recentActivity: DashboardActivityItem[];
  unreadNotificationsCount: number;
}
