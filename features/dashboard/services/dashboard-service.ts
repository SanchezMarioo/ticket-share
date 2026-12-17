import type {
  DashboardRawSnapshot,
  DashboardRepository,
} from "@/features/dashboard/repositories/dashboard-repository";
import type {
  DashboardActivityItem,
  DashboardData,
  DashboardPersonalSummary,
  DashboardRoomParticipant,
  DashboardRoomSummary,
} from "@/features/dashboard/types/dashboard";
import { buildProfileInitials } from "@/features/profile/schemas/profile.schema";
import { describeRoomEvent } from "@/features/rooms/services/room-events";
import type { ActionResult } from "@/types/common";

export interface AuthenticatedDashboardContext {
  internalUserId: string;
}

export interface DashboardServiceDeps {
  getContext: () => Promise<AuthenticatedDashboardContext | null>;
  repo: DashboardRepository;
}

export function buildDashboardDataFromSnapshot(snapshot: DashboardRawSnapshot): DashboardData {
  const roomById = new Map(snapshot.rooms.map((room) => [room.id, room]));
  const snapshotByRoomId = new Map(snapshot.roomSnapshots.map((item) => [item.room_id, item]));
  const participantSnapshotByKey = new Map(
    snapshot.participantSnapshots.map((item) => [`${item.room_id}:${item.participant_id}`, item]),
  );

  const participantById = new Map(snapshot.participants.map((p) => [p.id, p]));
  const activeParticipantsByRoomId = new Map<string, DashboardRoomParticipant[]>();

  for (const row of snapshot.participants) {
    if (row.status !== "active") {
      continue;
    }

    const mapped: DashboardRoomParticipant = {
      id: row.id,
      displayName: row.display_name,
      shortName: row.short_name,
      initials: buildProfileInitials(row.short_name || row.display_name),
      color: row.color_token,
      avatarUrl: row.avatar_url,
      participantKind: row.participant_kind,
      role: row.role,
      confirmationStatus: row.confirmation_status,
      isCurrentUser: row.participant_kind === "registered" && row.user_id === snapshot.user.id,
    };

    const list = activeParticipantsByRoomId.get(row.room_id) ?? [];
    list.push(mapped);
    activeParticipantsByRoomId.set(row.room_id, list);
  }

  let currentHostedRoomsCount = 0;
  let currentParticipatingOnlyRoomsCount = 0;
  let currentActiveRoomsCount = 0;
  let currentOpenRoomsCount = 0;
  let currentPendingReviewRoomsCount = 0;
  let currentLockedRoomsCount = 0;
  let currentFinalizedRoomsCount = 0;

  const rooms: DashboardRoomSummary[] = snapshot.rooms.map((room) => {
    const activeParticipants = activeParticipantsByRoomId.get(room.id) ?? [];
    const myParticipant = activeParticipants.find((participant) => participant.isCurrentUser);
    const isCurrentHost = room.host_user_id === snapshot.user.id;
    const currentUserRole = myParticipant?.role ?? (isCurrentHost ? "host" : "participant");

    if (isCurrentHost) {
      currentHostedRoomsCount += 1;
    } else {
      currentParticipatingOnlyRoomsCount += 1;
    }

    if (room.status === "finalizada") {
      currentFinalizedRoomsCount += 1;
    } else {
      currentActiveRoomsCount += 1;
      if (room.status === "abierta") {
        currentOpenRoomsCount += 1;
      } else if (room.status === "pendiente_revision") {
        currentPendingReviewRoomsCount += 1;
      } else if (room.status === "bloqueada") {
        currentLockedRoomsCount += 1;
      }
    }

    let finalSnapshot: DashboardRoomSummary["finalSnapshot"] = null;
    if (room.status === "finalizada") {
      const roomSnapshot = snapshotByRoomId.get(room.id);
      if (roomSnapshot) {
        const mySnapshot = myParticipant
          ? participantSnapshotByKey.get(`${room.id}:${myParticipant.id}`)
          : undefined;
        finalSnapshot = {
          roomGrandTotalCents: roomSnapshot.room_grand_total_cents,
          myTotalDueCents: mySnapshot?.total_due_cents ?? null,
        };
      }
    }

    return {
      id: room.id,
      roomCode: room.room_code,
      name: room.name,
      description: room.description,
      status: room.status,
      currency: room.currency,
      accessMode: room.access_mode,
      registrationRequirement: room.registration_requirement,
      currentUserRole,
      isCurrentHost,
      currentUserConfirmationStatus: myParticipant?.confirmationStatus ?? "pending",
      activeParticipants,
      activeParticipantsCount: activeParticipants.length,
      createdAt: room.created_at,
      updatedAt: room.updated_at,
      lastActivityAt: room.last_activity_at,
      finishedAt: room.finished_at,
      finalSnapshot,
    };
  });

  const recentActivity: DashboardActivityItem[] = [];
  for (const event of snapshot.events) {
    const room = roomById.get(event.room_id);
    if (!room) {
      continue;
    }

    const actor = event.actor_participant_id
      ? participantById.get(event.actor_participant_id)
      : undefined;

    const actorName = actor
      ? actor.display_name
      : event.actor_type === "system"
        ? "Sistema"
        : "Participante";
    const actorShortName = actor
      ? actor.short_name
      : event.actor_type === "system"
        ? "Sistema"
        : "Comensal";

    recentActivity.push({
      id: event.id,
      roomId: room.id,
      roomName: room.name,
      roomCode: room.room_code,
      eventType: event.event_type,
      actorType: event.actor_type,
      actorName,
      actorShortName,
      actorInitials: buildProfileInitials(actorShortName || actorName),
      actorColor: actor?.color_token ?? "cobalt",
      actorAvatarUrl: actor?.avatar_url ?? null,
      actionText: describeRoomEvent(event.event_type, event.payload),
      createdAt: event.created_at,
    });
  }

  const summary: DashboardPersonalSummary = {
    currentRoomsTotalCount: rooms.length,
    currentHostedRoomsCount,
    currentParticipatingOnlyRoomsCount,
    currentActiveRoomsCount,
    currentOpenRoomsCount,
    currentPendingReviewRoomsCount,
    currentLockedRoomsCount,
    currentFinalizedRoomsCount,
    historicalHostedRoomsCount: snapshot.statistics.rooms_hosted_count,
    historicalParticipatedRoomsCount: snapshot.statistics.rooms_participated_count,
    historicalFinalizedRoomsCount: snapshot.statistics.rooms_finalized_count,
    historicalTicketsSharedCount: snapshot.statistics.tickets_shared_count,
    currencyStatistics: snapshot.currencyStatistics.map((entry) => ({
      currency: entry.currency,
      finalizedRoomsCount: entry.finalized_rooms_count,
      cumulativeConsumedCents: entry.cumulative_consumed_cents,
    })),
  };

  return {
    user: {
      id: snapshot.user.id,
      displayName: snapshot.user.display_name,
      shortName: snapshot.user.short_name,
      avatarUrl: snapshot.user.avatar_url,
      defaultColor: snapshot.user.default_color,
    },
    summary,
    rooms,
    recentActivity,
    unreadNotificationsCount: snapshot.unreadNotificationsCount,
  };
}

export async function getMyDashboardData(
  deps: DashboardServiceDeps,
): Promise<ActionResult<DashboardData>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para ver tu resumen de TicketShare." };
  }

  try {
    const snapshot = await deps.repo.fetchDashboardSnapshot(ctx.internalUserId);
    return { ok: true, data: buildDashboardDataFromSnapshot(snapshot) };
  } catch {
    return {
      ok: false,
      error: "No pudimos cargar tus salas ni estadísticas desde Supabase. Inténtalo de nuevo.",
    };
  }
}
