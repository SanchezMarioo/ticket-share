import {
  dashboardCurrencyStatisticsRowSchema,
  dashboardParticipantBalanceSnapshotRowSchema,
  dashboardRoomBalanceSnapshotRowSchema,
  dashboardRoomEventRowSchema,
  dashboardRoomParticipantRowSchema,
  dashboardRoomRowSchema,
  dashboardStatisticsRowSchema,
  dashboardUserRowSchema,
  type DashboardCurrencyStatisticsRow,
  type DashboardParticipantBalanceSnapshotRow,
  type DashboardRoomBalanceSnapshotRow,
  type DashboardRoomEventRow,
  type DashboardRoomParticipantRow,
  type DashboardRoomRow,
  type DashboardStatisticsRow,
  type DashboardUserRow,
} from "@/features/dashboard/schemas/dashboard.schema";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

type SupabaseServerClient = ReturnType<typeof createServerSupabaseClient>;

const MAX_DASHBOARD_ROOMS = 50;
const MAX_RECENT_EVENTS = 12;

export interface DashboardRawSnapshot {
  user: DashboardUserRow;
  statistics: DashboardStatisticsRow;
  currencyStatistics: DashboardCurrencyStatisticsRow[];
  rooms: DashboardRoomRow[];
  participants: DashboardRoomParticipantRow[];
  roomSnapshots: DashboardRoomBalanceSnapshotRow[];
  participantSnapshots: DashboardParticipantBalanceSnapshotRow[];
  events: DashboardRoomEventRow[];
  unreadNotificationsCount: number;
}

export interface DashboardRepository {
  fetchDashboardSnapshot: (internalUserId: string) => Promise<DashboardRawSnapshot>;
}

export function createSupabaseDashboardRepository(
  supabase: SupabaseServerClient,
): DashboardRepository {
  return {
    async fetchDashboardSnapshot(internalUserId) {
      const [userRes, statsRes, currencyStatsRes, roomsRes, notificationsRes] = await Promise.all([
        supabase
          .from("users")
          .select("id, display_name, short_name, avatar_url, default_color")
          .eq("id", internalUserId)
          .is("deleted_at", null)
          .single(),
        supabase
          .from("user_statistics")
          .select(
            "rooms_hosted_count, rooms_participated_count, rooms_finalized_count, tickets_shared_count",
          )
          .eq("user_id", internalUserId)
          .maybeSingle(),
        supabase
          .from("user_currency_statistics")
          .select("currency, finalized_rooms_count, cumulative_consumed_cents")
          .eq("user_id", internalUserId)
          .order("currency", { ascending: true }),
        supabase
          .from("rooms")
          .select(
            "id, host_user_id, room_code, name, description, status, currency, access_mode, registration_requirement, created_at, updated_at, last_activity_at, locked_at, finished_at",
          )
          .order("last_activity_at", { ascending: false })
          .limit(MAX_DASHBOARD_ROOMS),
        supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("recipient_user_id", internalUserId)
          .is("read_at", null),
      ]);

      if (userRes.error || !userRes.data) {
        throw new Error(userRes.error?.message ?? "No se pudo cargar la identidad del usuario.");
      }

      if (statsRes.error) {
        throw new Error(statsRes.error.message);
      }

      if (currencyStatsRes.error) {
        throw new Error(currencyStatsRes.error.message);
      }

      if (roomsRes.error) {
        throw new Error(roomsRes.error.message);
      }

      if (notificationsRes.error) {
        throw new Error(notificationsRes.error.message);
      }

      const user = dashboardUserRowSchema.parse(userRes.data);
      const statistics: DashboardStatisticsRow = statsRes.data
        ? dashboardStatisticsRowSchema.parse(statsRes.data)
        : {
            rooms_hosted_count: 0,
            rooms_participated_count: 0,
            rooms_finalized_count: 0,
            tickets_shared_count: 0,
          };

      const currencyStatistics = (currencyStatsRes.data ?? []).map((entry) =>
        dashboardCurrencyStatisticsRowSchema.parse(entry),
      );
      const rooms = (roomsRes.data ?? []).map((entry) => dashboardRoomRowSchema.parse(entry));
      const unreadNotificationsCount = notificationsRes.count ?? 0;

      if (rooms.length === 0) {
        return {
          user,
          statistics,
          currencyStatistics,
          rooms: [],
          participants: [],
          roomSnapshots: [],
          participantSnapshots: [],
          events: [],
          unreadNotificationsCount,
        };
      }

      const roomIds = rooms.map((room) => room.id);
      const finalizedRoomIds = rooms
        .filter((room) => room.status === "finalizada")
        .map((room) => room.id);

      const [participantsRes, eventsRes, roomSnapshotsRes, participantSnapshotsRes] =
        await Promise.all([
          supabase
            .from("room_participants")
            .select(
              "id, room_id, participant_kind, user_id, role, status, display_name, short_name, color_token, avatar_url, confirmation_status, joined_at",
            )
            .in("room_id", roomIds)
            .order("joined_at", { ascending: true }),
          supabase
            .from("room_events")
            .select(
              "id, room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload, created_at",
            )
            .in("room_id", roomIds)
            .order("created_at", { ascending: false })
            .limit(MAX_RECENT_EVENTS),
          finalizedRoomIds.length > 0
            ? supabase
                .from("room_balance_snapshots")
                .select("id, room_id, currency, room_grand_total_cents, created_at")
                .in("room_id", finalizedRoomIds)
            : Promise.resolve({ data: [], error: null }),
          finalizedRoomIds.length > 0
            ? supabase
                .from("participant_balance_snapshots")
                .select("room_id, participant_id, total_due_cents")
                .in("room_id", finalizedRoomIds)
            : Promise.resolve({ data: [], error: null }),
        ]);

      if (participantsRes.error) {
        throw new Error(participantsRes.error.message);
      }

      if (eventsRes.error) {
        throw new Error(eventsRes.error.message);
      }

      if (roomSnapshotsRes.error) {
        throw new Error(roomSnapshotsRes.error.message);
      }

      if (participantSnapshotsRes.error) {
        throw new Error(participantSnapshotsRes.error.message);
      }

      return {
        user,
        statistics,
        currencyStatistics,
        rooms,
        participants: (participantsRes.data ?? []).map((entry) =>
          dashboardRoomParticipantRowSchema.parse(entry),
        ),
        roomSnapshots: (roomSnapshotsRes.data ?? []).map((entry) =>
          dashboardRoomBalanceSnapshotRowSchema.parse(entry),
        ),
        participantSnapshots: (participantSnapshotsRes.data ?? []).map((entry) =>
          dashboardParticipantBalanceSnapshotRowSchema.parse(entry),
        ),
        events: (eventsRes.data ?? []).map((entry) => dashboardRoomEventRowSchema.parse(entry)),
        unreadNotificationsCount,
      };
    },
  };
}
