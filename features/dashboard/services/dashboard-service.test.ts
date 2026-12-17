import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type {
  DashboardRawSnapshot,
  DashboardRepository,
} from "@/features/dashboard/repositories/dashboard-repository";
import {
  buildDashboardDataFromSnapshot,
  getMyDashboardData,
  type DashboardServiceDeps,
} from "@/features/dashboard/services/dashboard-service";
import {
  dashboardCurrencyStatisticsRowSchema,
  dashboardRoomRowSchema,
} from "@/features/dashboard/schemas/dashboard.schema";
import { formatCents, formatRelativeTimeEs } from "@/lib/formatters";

const USER_A_ID = "a5567219-5376-44b5-b4d6-14726f5afa1d";
const USER_B_ID = "82ff72f3-a416-4235-9227-d7c9cc76637c";

function createBaseUser(id: string, displayName: string, shortName: string) {
  return {
    id,
    display_name: displayName,
    short_name: shortName,
    avatar_url: null,
    default_color: "cobalt" as const,
  };
}

function createEmptySnapshot(userId = USER_A_ID): DashboardRawSnapshot {
  return {
    user: createBaseUser(userId, "Cuenta Real", "Real"),
    statistics: {
      rooms_hosted_count: 0,
      rooms_participated_count: 0,
      rooms_finalized_count: 0,
      tickets_shared_count: 0,
    },
    currencyStatistics: [],
    rooms: [],
    participants: [],
    roomSnapshots: [],
    participantSnapshots: [],
    events: [],
    unreadNotificationsCount: 0,
  };
}

function createRlsScopedDeps(
  snapshotsByUserId: Record<string, DashboardRawSnapshot>,
  authenticatedUserId: string | null,
): DashboardServiceDeps {
  const repo: DashboardRepository = {
    async fetchDashboardSnapshot(internalUserId) {
      const snap = snapshotsByUserId[internalUserId];
      if (!snap) {
        throw new Error("Usuario no encontrado o sin acceso RLS");
      }
      return structuredClone(snap);
    },
  };

  return {
    getContext: async () => (authenticatedUserId ? { internalUserId: authenticatedUserId } : null),
    repo,
  };
}

describe("Dashboard real conectado a Supabase", () => {
  it("devuelve estado vacío honesto para un usuario sin salas ni actividad", async () => {
    const deps = createRlsScopedDeps({ [USER_A_ID]: createEmptySnapshot(USER_A_ID) }, USER_A_ID);

    const result = await getMyDashboardData(deps);
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.data.rooms.length, 0);
    assert.equal(result.data.recentActivity.length, 0);
    assert.equal(result.data.unreadNotificationsCount, 0);
    assert.deepEqual(result.data.summary, {
      currentRoomsTotalCount: 0,
      currentHostedRoomsCount: 0,
      currentParticipatingOnlyRoomsCount: 0,
      currentActiveRoomsCount: 0,
      currentOpenRoomsCount: 0,
      currentPendingReviewRoomsCount: 0,
      currentLockedRoomsCount: 0,
      currentFinalizedRoomsCount: 0,
      historicalHostedRoomsCount: 0,
      historicalParticipatedRoomsCount: 0,
      historicalFinalizedRoomsCount: 0,
      historicalTicketsSharedCount: 0,
      currencyStatistics: [],
    });
  });

  it("diferencia salas alojadas actualmente vs rooms_hosted_count histórico y salas de otros", async () => {
    const roomHostedByA = "11111111-1111-4111-8111-111111111111";
    const roomHostedByBFinalized = "22222222-2222-4222-8222-222222222222";
    const roomTransferredToB = "33333333-3333-4333-8333-333333333333";

    const partAInRoom1 = "aaaa1111-1111-4111-8111-111111111111";
    const partBInRoom1Left = "bbbb1111-1111-4111-8111-111111111111";
    const partBInRoom2 = "bbbb2222-2222-4222-8222-222222222222";
    const partAInRoom2 = "aaaa2222-2222-4222-8222-222222222222";
    const partAInRoom3 = "aaaa3333-3333-4333-8333-333333333333";
    const partBInRoom3 = "bbbb3333-3333-4333-8333-333333333333";

    const snapshotForA: DashboardRawSnapshot = {
      user: createBaseUser(USER_A_ID, "Usuario Uno", "Uno"),
      // Histórico incluye una sala antigua ya purgada (3 creadas históricamente, 4 participadas)
      statistics: {
        rooms_hosted_count: 3,
        rooms_participated_count: 4,
        rooms_finalized_count: 2,
        tickets_shared_count: 5,
      },
      currencyStatistics: [
        {
          currency: "EUR",
          finalized_rooms_count: 2,
          cumulative_consumed_cents: 4520,
        },
      ],
      rooms: [
        {
          id: roomHostedByA,
          host_user_id: USER_A_ID,
          room_code: "MENSAL01",
          name: "Comida de equipo",
          description: "Primer encuentro",
          status: "abierta",
          currency: "EUR",
          access_mode: "por_codigo",
          registration_requirement: "opcional",
          created_at: "2026-12-16T12:00:00.000Z",
          updated_at: "2026-12-17T10:00:00.000Z",
          last_activity_at: "2026-12-17T14:00:00.000Z",
          locked_at: null,
          finished_at: null,
        },
        {
          id: roomTransferredToB,
          host_user_id: USER_B_ID, // Anfitrión transferido: A fue creador histórico pero ya no es host actual
          room_code: "TRN00002",
          name: "Viaje de montaña",
          description: null,
          status: "pendiente_revision",
          currency: "USD",
          access_mode: "abierta",
          registration_requirement: "obligatorio",
          created_at: "2026-12-15T12:00:00.000Z",
          updated_at: "2026-12-17T09:00:00.000Z",
          last_activity_at: "2026-12-17T12:00:00.000Z",
          locked_at: null,
          finished_at: null,
        },
        {
          id: roomHostedByBFinalized,
          host_user_id: USER_B_ID,
          room_code: "FIN00003",
          name: "Cena cerrada",
          description: "Snapshot real guardado",
          status: "finalizada",
          currency: "EUR",
          access_mode: "solo_invitacion",
          registration_requirement: "obligatorio",
          created_at: "2026-12-10T12:00:00.000Z",
          updated_at: "2026-12-11T12:00:00.000Z",
          last_activity_at: "2026-12-11T12:00:00.000Z",
          locked_at: "2026-12-11T11:00:00.000Z",
          finished_at: "2026-12-11T12:00:00.000Z",
        },
      ],
      participants: [
        {
          id: partAInRoom1,
          room_id: roomHostedByA,
          participant_kind: "registered",
          user_id: USER_A_ID,
          role: "host",
          status: "active",
          display_name: "Usuario Uno",
          short_name: "Uno",
          color_token: "cobalt",
          avatar_url: null,
          confirmation_status: "confirmed",
          joined_at: "2026-12-16T12:00:00.000Z",
        },
        {
          id: partBInRoom1Left,
          room_id: roomHostedByA,
          participant_kind: "registered",
          user_id: USER_B_ID,
          role: "participant",
          status: "left", // Salió de la sala: no cuenta como activo ni sale en chips actuales
          display_name: "Participante Saliente",
          short_name: "Saliente",
          color_token: "rose",
          avatar_url: null,
          confirmation_status: "pending",
          joined_at: "2026-12-16T12:05:00.000Z",
        },
        {
          id: partBInRoom3,
          room_id: roomTransferredToB,
          participant_kind: "registered",
          user_id: USER_B_ID,
          role: "host",
          status: "active",
          display_name: "Anfitrión Actual",
          short_name: "Anfitrión",
          color_token: "teal",
          avatar_url: null,
          confirmation_status: "confirmed",
          joined_at: "2026-12-15T12:00:00.000Z",
        },
        {
          id: partAInRoom3,
          room_id: roomTransferredToB,
          participant_kind: "registered",
          user_id: USER_A_ID,
          role: "participant",
          status: "active",
          display_name: "Usuario Uno",
          short_name: "Uno",
          color_token: "cobalt",
          avatar_url: null,
          confirmation_status: "pending",
          joined_at: "2026-12-15T12:01:00.000Z",
        },
        {
          id: partBInRoom2,
          room_id: roomHostedByBFinalized,
          participant_kind: "registered",
          user_id: USER_B_ID,
          role: "host",
          status: "active",
          display_name: "Anfitrión Cena",
          short_name: "Cena",
          color_token: "olive",
          avatar_url: null,
          confirmation_status: "confirmed",
          joined_at: "2026-12-10T12:00:00.000Z",
        },
        {
          id: partAInRoom2,
          room_id: roomHostedByBFinalized,
          participant_kind: "registered",
          user_id: USER_A_ID,
          role: "participant",
          status: "active",
          display_name: "Usuario Uno",
          short_name: "Uno",
          color_token: "cobalt",
          avatar_url: null,
          confirmation_status: "confirmed",
          joined_at: "2026-12-10T12:05:00.000Z",
        },
      ],
      roomSnapshots: [
        {
          id: "99999999-9999-4999-8999-999999999999",
          room_id: roomHostedByBFinalized,
          currency: "EUR",
          room_grand_total_cents: 6400,
          created_at: "2026-12-11T12:00:00.000Z",
        },
      ],
      participantSnapshots: [
        {
          room_id: roomHostedByBFinalized,
          participant_id: partAInRoom2,
          total_due_cents: 2150,
        },
      ],
      events: [
        {
          id: "eeee1111-1111-4111-8111-111111111111",
          room_id: roomHostedByA,
          actor_participant_id: partBInRoom1Left,
          actor_type: "user",
          event_type: "participant_left",
          entity_type: "room_participant",
          entity_id: partBInRoom1Left,
          payload: { strategy: "release_consumptions" },
          created_at: "2026-12-17T13:50:00.000Z",
        },
        {
          id: "eeee2222-2222-4222-8222-222222222222",
          room_id: roomHostedByBFinalized,
          actor_participant_id: partBInRoom2,
          actor_type: "user",
          event_type: "room_finalized",
          entity_type: "room_balance_snapshot",
          entity_id: "99999999-9999-4999-8999-999999999999",
          payload: { grand_total_cents: 6400, currency: "EUR" },
          created_at: "2026-12-11T12:00:00.000Z",
        },
      ],
      unreadNotificationsCount: 2,
    };

    const dashboard = buildDashboardDataFromSnapshot(snapshotForA);

    // Salas actuales vs rooms_hosted_count histórico
    assert.equal(dashboard.summary.currentRoomsTotalCount, 3);
    assert.equal(dashboard.summary.currentHostedRoomsCount, 1);
    assert.equal(dashboard.summary.currentParticipatingOnlyRoomsCount, 2);
    assert.equal(dashboard.summary.historicalHostedRoomsCount, 3);
    assert.equal(dashboard.summary.historicalParticipatedRoomsCount, 4);
    assert.equal(dashboard.summary.historicalFinalizedRoomsCount, 2);
    assert.equal(dashboard.summary.historicalTicketsSharedCount, 5);
    assert.equal(dashboard.summary.currentActiveRoomsCount, 2);
    assert.equal(dashboard.summary.currentOpenRoomsCount, 1);
    assert.equal(dashboard.summary.currentPendingReviewRoomsCount, 1);
    assert.equal(dashboard.summary.currentLockedRoomsCount, 0);
    assert.equal(dashboard.summary.currentFinalizedRoomsCount, 1);
    assert.equal(dashboard.unreadNotificationsCount, 2);

    // Salas abiertas NO inventan snapshot; sala finalizada SÍ expone snapshot real
    const openRoom = dashboard.rooms[0];
    assert.ok(openRoom);
    assert.equal(openRoom.isCurrentHost, true);
    assert.equal(openRoom.activeParticipantsCount, 1); // B salió (left), no se cuenta como activo
    assert.equal(openRoom.finalSnapshot, null);

    const finalizedRoom = dashboard.rooms[2];
    assert.ok(finalizedRoom);
    assert.equal(finalizedRoom.isCurrentHost, false);
    assert.deepEqual(finalizedRoom.finalSnapshot, {
      roomGrandTotalCents: 6400,
      myTotalDueCents: 2150,
    });

    // Eventos resuelven actor incluso si salió tras emitir el evento
    assert.equal(dashboard.recentActivity.length, 2);
    assert.equal(dashboard.recentActivity[0]?.actorName, "Participante Saliente");
    assert.equal(dashboard.recentActivity[0]?.actionText, "salió de la sala");
    assert.match(dashboard.recentActivity[1]?.actionText ?? "", /finalizó la sala/);
  });

  it("aisla correctamente usuarios y gestiona errores de sesión o consulta sin filtrar secretos", async () => {
    const snapA = createEmptySnapshot(USER_A_ID);
    const snapB = createEmptySnapshot(USER_B_ID);
    snapB.user.display_name = "Usuario B Privado";

    // Sin sesión
    const unauth = await getMyDashboardData(
      createRlsScopedDeps({ [USER_A_ID]: snapA, [USER_B_ID]: snapB }, null),
    );
    assert.equal(unauth.ok, false);

    // Usuario A ve solo su identidad y estadísticas, nunca las de B
    const resA = await getMyDashboardData(
      createRlsScopedDeps({ [USER_A_ID]: snapA, [USER_B_ID]: snapB }, USER_A_ID),
    );
    assert.equal(resA.ok, true);
    if (resA.ok) {
      assert.equal(resA.data.user.id, USER_A_ID);
      assert.notEqual(resA.data.user.displayName, "Usuario B Privado");
    }

    // Fallo de consulta SQL controlado
    const failingDeps: DashboardServiceDeps = {
      getContext: async () => ({ internalUserId: USER_A_ID }),
      repo: {
        async fetchDashboardSnapshot() {
          throw new Error("ECONNREFUSED postgresql://secret-internal");
        },
      },
    };

    const failed = await getMyDashboardData(failingDeps);
    assert.equal(failed.ok, false);
    if (!failed.ok) {
      assert.doesNotMatch(failed.error, /postgresql|ECONNREFUSED|secret/i);
    }
  });

  it("valida filas con Zod estricto y formatea importes/fechas de dominio", () => {
    assert.equal(
      dashboardCurrencyStatisticsRowSchema.safeParse({
        currency: "usd",
        finalized_rooms_count: 1,
        cumulative_consumed_cents: 100,
      }).success,
      false,
    );

    assert.equal(
      dashboardRoomRowSchema.safeParse({
        id: USER_A_ID,
        host_user_id: USER_B_ID,
        room_code: "VALID001",
        name: "Sala prueba",
        description: null,
        status: "en_curso", // estado legacy del prototipo rechazado por Zod real
        currency: "EUR",
        access_mode: "abierta",
        registration_requirement: "opcional",
        created_at: "2026-12-17T10:00:00.000Z",
        updated_at: "2026-12-17T10:00:00.000Z",
        last_activity_at: "2026-12-17T10:00:00.000Z",
        locked_at: null,
        finished_at: null,
      }).success,
      false,
    );

    assert.match(formatCents(2150, "EUR"), /21,50/);
    assert.equal(
      formatRelativeTimeEs("2026-12-17T12:00:00.000Z", new Date("2026-12-17T12:00:30.000Z")),
      "Ahora mismo",
    );
    assert.equal(
      formatRelativeTimeEs("2026-12-17T11:50:00.000Z", new Date("2026-12-17T12:00:00.000Z")),
      "Hace 10 min",
    );
  });

  it("verifica ausencia completa de datos y proveedores de demostración en el workspace", () => {
    const obsoleteDemoFiles = [
      "../fixtures/mock-dashboard.ts",
      "../../rooms/fixtures/mock-rooms.ts",
      "../../rooms/context/demo-workspace-context.tsx",
      "../../rooms/types/demo-room.ts",
      "../../rooms/services/room-preview.ts",
    ];
    for (const rel of obsoleteDemoFiles) {
      assert.equal(
        existsSync(new URL(rel, import.meta.url)),
        false,
        `${rel} debe haberse eliminado`,
      );
    }

    const filesToAudit = [
      "../components/dashboard-view.tsx",
      "../../../components/layout/workspace-shell.tsx",
      "../../../components/layout/workspace-dialogs.tsx",
      "../../../components/layout/app-providers.tsx",
      "../../../components/shared/join-room-dialog.tsx",
      "../../rooms/components/create-room-wizard.tsx",
      "../../rooms/components/room-workspace-view.tsx",
      "../../rooms/components/room-balance-view.tsx",
      "../../landing/components/landing-view.tsx",
      "../../../app/(workspace)/dashboard/page.tsx",
      "../../../app/(workspace)/rooms/[roomId]/page.tsx",
      "../../../app/(workspace)/rooms/[roomId]/balance/page.tsx",
    ];

    const forbiddenPattern =
      /Mario Gómez|mariog|TS-4829|cena-viernes|Laura Martín|Carlos Ruiz|Sofía Navarro|Elena Vidal|118,45|18 ítems|94 %|useDemoWorkspace|DemoWorkspaceProvider|MOCK_ROOMS|MOCK_PERSONAL_STATS|MOCK_RECENT_ACTIVITY/;

    for (const rel of filesToAudit) {
      const content = readFileSync(new URL(rel, import.meta.url), "utf8");
      assert.doesNotMatch(content, forbiddenPattern, `Referencia demo detectada en ${rel}`);
    }

    const dashboardViewSource = readFileSync(
      new URL("../components/dashboard-view.tsx", import.meta.url),
      "utf8",
    );
    assert.match(dashboardViewSource, /DashboardLoadingSkeleton/);
    assert.match(dashboardViewSource, /ErrorState/);
    assert.match(dashboardViewSource, /Reintentar/);
    assert.match(dashboardViewSource, /EmptyState/);
    assert.match(dashboardViewSource, /Salas que alojas actualmente/);
    assert.match(dashboardViewSource, /Salas creadas como anfitrión/);
  });
});
