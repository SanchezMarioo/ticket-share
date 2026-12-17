import { z } from "zod";
import {
  PARTICIPANT_COLOR_TOKENS,
  type UpdateProfileIdentityInput,
  type UpdateUserPreferencesInput,
} from "@/features/profile/schemas/profile.schema";
import type {
  FullUserProfile,
  UserCurrencyStatisticsRecord,
  UserPreferencesRecord,
  UserProfileRecord,
  UserStatisticsRecord,
} from "@/features/profile/types/profile";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

type SupabaseServerClient = ReturnType<typeof createServerSupabaseClient>;

const userRowSchema = z.object({
  id: z.string().uuid(),
  clerk_user_id: z.string().min(1),
  email: z.string().min(1),
  display_name: z.string().min(1),
  short_name: z.string().min(1),
  avatar_url: z.string().nullable(),
  default_color: z.enum(PARTICIPANT_COLOR_TOKENS),
  created_at: z.string(),
  updated_at: z.string(),
});

const preferencesRowSchema = z.object({
  default_currency: z.string().length(3),
  locale: z.string().min(2),
  notify_room_activity: z.boolean(),
  notify_participant_changes: z.boolean(),
  notify_retention_warnings: z.boolean(),
  updated_at: z.string(),
});

const statisticsRowSchema = z.object({
  rooms_hosted_count: z.number().int().nonnegative(),
  rooms_participated_count: z.number().int().nonnegative(),
  rooms_finalized_count: z.number().int().nonnegative(),
  tickets_shared_count: z.number().int().nonnegative(),
  updated_at: z.string(),
});

const currencyStatsRowSchema = z.object({
  currency: z.string().length(3),
  finalized_rooms_count: z.number().int().nonnegative(),
  cumulative_consumed_cents: z.union([z.number(), z.string()]).transform((val) => Number(val)),
  updated_at: z.string(),
});

function mapUserRow(raw: unknown): UserProfileRecord {
  const row = userRowSchema.parse(raw);
  return {
    id: row.id,
    clerkUserId: row.clerk_user_id,
    email: row.email,
    displayName: row.display_name,
    shortName: row.short_name,
    avatarUrl: row.avatar_url,
    defaultColor: row.default_color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPreferencesRow(raw: unknown): UserPreferencesRecord {
  const row = preferencesRowSchema.parse(raw);
  return {
    defaultCurrency: row.default_currency,
    locale: row.locale,
    notifyRoomActivity: row.notify_room_activity,
    notifyParticipantChanges: row.notify_participant_changes,
    notifyRetentionWarnings: row.notify_retention_warnings,
    updatedAt: row.updated_at,
  };
}

function mapStatisticsRow(raw: unknown): UserStatisticsRecord {
  const row = statisticsRowSchema.parse(raw);
  return {
    roomsHostedCount: row.rooms_hosted_count,
    roomsParticipatedCount: row.rooms_participated_count,
    roomsFinalizedCount: row.rooms_finalized_count,
    ticketsSharedCount: row.tickets_shared_count,
    updatedAt: row.updated_at,
  };
}

export interface ProfileRepository {
  getProfileByInternalId: (internalUserId: string) => Promise<FullUserProfile>;
  updateIdentity: (
    internalUserId: string,
    input: UpdateProfileIdentityInput,
  ) => Promise<UserProfileRecord>;
  upsertPreferences: (
    internalUserId: string,
    input: UpdateUserPreferencesInput,
  ) => Promise<UserPreferencesRecord>;
}

export function createSupabaseProfileRepository(supabase: SupabaseServerClient): ProfileRepository {
  return {
    async getProfileByInternalId(internalUserId) {
      const [userRes, prefsRes, statsRes, currencyStatsRes] = await Promise.all([
        supabase
          .from("users")
          .select(
            "id, clerk_user_id, email, display_name, short_name, avatar_url, default_color, created_at, updated_at",
          )
          .eq("id", internalUserId)
          .is("deleted_at", null)
          .single(),
        supabase
          .from("user_preferences")
          .select(
            "default_currency, locale, notify_room_activity, notify_participant_changes, notify_retention_warnings, updated_at",
          )
          .eq("user_id", internalUserId)
          .maybeSingle(),
        supabase
          .from("user_statistics")
          .select(
            "rooms_hosted_count, rooms_participated_count, rooms_finalized_count, tickets_shared_count, updated_at",
          )
          .eq("user_id", internalUserId)
          .maybeSingle(),
        supabase
          .from("user_currency_statistics")
          .select("currency, finalized_rooms_count, cumulative_consumed_cents, updated_at")
          .eq("user_id", internalUserId)
          .order("currency", { ascending: true }),
      ]);

      if (userRes.error || !userRes.data) {
        throw new Error(userRes.error?.message ?? "No se pudo cargar el perfil del usuario.");
      }

      if (prefsRes.error) {
        throw new Error(prefsRes.error.message);
      }

      if (statsRes.error) {
        throw new Error(statsRes.error.message);
      }

      if (currencyStatsRes.error) {
        throw new Error(currencyStatsRes.error.message);
      }

      const user = mapUserRow(userRes.data);

      const preferences: UserPreferencesRecord = prefsRes.data
        ? mapPreferencesRow(prefsRes.data)
        : {
            defaultCurrency: "EUR",
            locale: "es-ES",
            notifyRoomActivity: true,
            notifyParticipantChanges: true,
            notifyRetentionWarnings: true,
            updatedAt: null,
          };

      const statistics: UserStatisticsRecord = statsRes.data
        ? mapStatisticsRow(statsRes.data)
        : {
            roomsHostedCount: 0,
            roomsParticipatedCount: 0,
            roomsFinalizedCount: 0,
            ticketsSharedCount: 0,
            updatedAt: null,
          };

      const currencyStatistics: UserCurrencyStatisticsRecord[] = (currencyStatsRes.data ?? []).map(
        (entry) => {
          const row = currencyStatsRowSchema.parse(entry);
          return {
            currency: row.currency,
            finalizedRoomsCount: row.finalized_rooms_count,
            cumulativeConsumedCents: row.cumulative_consumed_cents,
            updatedAt: row.updated_at,
          };
        },
      );

      return { user, preferences, statistics, currencyStatistics };
    },

    async updateIdentity(internalUserId, input) {
      const updatePayload: {
        display_name: string;
        short_name: string;
        default_color: UpdateProfileIdentityInput["defaultColor"];
        avatar_url?: string | null;
      } = {
        display_name: input.displayName,
        short_name: input.shortName,
        default_color: input.defaultColor,
      };

      if (input.avatarUrl !== undefined) {
        updatePayload.avatar_url = input.avatarUrl;
      }

      const { data, error } = await supabase
        .from("users")
        .update(updatePayload)
        .eq("id", internalUserId)
        .is("deleted_at", null)
        .select(
          "id, clerk_user_id, email, display_name, short_name, avatar_url, default_color, created_at, updated_at",
        )
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? "No se pudo actualizar la información de perfil.");
      }

      return mapUserRow(data);
    },

    async upsertPreferences(internalUserId, input) {
      const { data, error } = await supabase
        .from("user_preferences")
        .upsert(
          {
            user_id: internalUserId,
            default_currency: input.defaultCurrency,
            locale: input.locale,
            notify_room_activity: input.notifyRoomActivity,
            notify_participant_changes: input.notifyParticipantChanges,
            notify_retention_warnings: input.notifyRetentionWarnings,
          },
          { onConflict: "user_id" },
        )
        .select(
          "default_currency, locale, notify_room_activity, notify_participant_changes, notify_retention_warnings, updated_at",
        )
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? "No se pudieron guardar las preferencias.");
      }

      return mapPreferencesRow(data);
    },
  };
}
