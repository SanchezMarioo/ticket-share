import type { ParticipantColorToken } from "@/features/profile/schemas/profile.schema";

export interface UserProfileRecord {
  id: string;
  clerkUserId: string;
  email: string;
  displayName: string;
  shortName: string;
  avatarUrl: string | null;
  defaultColor: ParticipantColorToken;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferencesRecord {
  defaultCurrency: string;
  locale: string;
  notifyRoomActivity: boolean;
  notifyParticipantChanges: boolean;
  notifyRetentionWarnings: boolean;
  updatedAt: string | null;
}

export interface UserStatisticsRecord {
  roomsHostedCount: number;
  roomsParticipatedCount: number;
  roomsFinalizedCount: number;
  ticketsSharedCount: number;
  updatedAt: string | null;
}

export interface UserCurrencyStatisticsRecord {
  currency: string;
  finalizedRoomsCount: number;
  cumulativeConsumedCents: number;
  updatedAt: string;
}

export interface FullUserProfile {
  user: UserProfileRecord;
  preferences: UserPreferencesRecord;
  statistics: UserStatisticsRecord;
  currencyStatistics: UserCurrencyStatisticsRecord[];
}
