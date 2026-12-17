import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  createInitialDashboardStoreState,
  dashboardStoreReducer,
  deriveDashboardPhase,
} from "@/features/dashboard/services/dashboard-state";
import type { DashboardData } from "@/features/dashboard/types/dashboard";

function makeDashboardData(roomCount: number): DashboardData {
  const rooms = Array.from({ length: roomCount }, (_, idx) => ({
    id: `room-${idx + 1}`,
    roomCode: `TS-000${idx + 1}`,
    name: `Sala ${idx + 1}`,
    description: null,
    status: "abierta" as const,
    currency: "EUR",
    accessMode: "abierta" as const,
    registrationRequirement: "opcional" as const,
    isDiscoverable: true,
    isCurrentHost: true,
    currentUserRole: "host" as const,
    currentUserConfirmationStatus: "pending" as const,
    activeParticipantsCount: 1,
    activeParticipants: [],
    createdAt: "2026-12-17T12:00:00.000Z",
    updatedAt: "2026-12-17T12:00:00.000Z",
    lastActivityAt: "2026-12-17T12:00:00.000Z",
    finishedAt: null,
    finalSnapshot: null,
  }));

  return {
    user: {
      id: "11111111-1111-4111-8111-111111111111",
      displayName: "Mario",
      shortName: "Mario",
      defaultColor: "cobalt",
      avatarUrl: null,
    },
    summary: {
      currentRoomsTotalCount: roomCount,
      currentHostedRoomsCount: roomCount,
      currentParticipatingOnlyRoomsCount: 0,
      currentActiveRoomsCount: roomCount,
      currentOpenRoomsCount: roomCount,
      currentPendingReviewRoomsCount: 0,
      currentLockedRoomsCount: 0,
      currentFinalizedRoomsCount: 0,
      historicalHostedRoomsCount: roomCount,
      historicalParticipatedRoomsCount: roomCount,
      historicalFinalizedRoomsCount: 0,
      historicalTicketsSharedCount: 0,
      currencyStatistics: [],
    },
    rooms,
    recentActivity: [],
    unreadNotificationsCount: 0,
  };
}

describe("dashboard-state", () => {
  it("distingue inicialización de Clerk, primera carga correcta y carga vacía", () => {
    const initial = createInitialDashboardStoreState(null);
    assert.equal(deriveDashboardPhase(initial, false), "initializing_auth");

    const loading = dashboardStoreReducer(initial, { type: "START_REQUEST", requestId: 1 });
    assert.equal(loading.isInitialLoading, true);
    assert.equal(loading.isRefreshing, false);
    assert.equal(deriveDashboardPhase(loading, true), "loading_initial");

    const loadedWithRooms = dashboardStoreReducer(loading, {
      type: "RESOLVE_REQUEST",
      requestId: 1,
      result: { ok: true, data: makeDashboardData(2) },
    });
    assert.equal(loadedWithRooms.isInitialLoading, false);
    assert.equal(loadedWithRooms.hasLoadedOnce, true);
    assert.equal(deriveDashboardPhase(loadedWithRooms, true), "ready");

    const loadedEmpty = dashboardStoreReducer(loading, {
      type: "RESOLVE_REQUEST",
      requestId: 1,
      result: { ok: true, data: makeDashboardData(0) },
    });
    assert.equal(loadedEmpty.isInitialLoading, false);
    assert.equal(deriveDashboardPhase(loadedEmpty, true), "empty");
  });

  it("evita que el skeleton quede bloqueado ante error inicial y permite reintento satisfactorio", () => {
    let state = createInitialDashboardStoreState("user_1");
    state = dashboardStoreReducer(state, { type: "START_REQUEST", requestId: 1 });
    state = dashboardStoreReducer(state, {
      type: "RESOLVE_REQUEST",
      requestId: 1,
      result: { ok: false, error: "Error temporal de Supabase" },
    });

    assert.equal(state.isInitialLoading, false);
    assert.equal(state.isRefreshing, false);
    assert.equal(state.data, null);
    assert.equal(deriveDashboardPhase(state, true), "error");

    // Reintento
    state = dashboardStoreReducer(state, { type: "START_REQUEST", requestId: 2 });
    assert.equal(state.isInitialLoading, true);
    assert.equal(deriveDashboardPhase(state, true), "loading_initial");

    state = dashboardStoreReducer(state, {
      type: "RESOLVE_REQUEST",
      requestId: 2,
      result: { ok: true, data: makeDashboardData(1) },
    });
    assert.equal(state.isInitialLoading, false);
    assert.equal(state.error, null);
    assert.equal(deriveDashboardPhase(state, true), "ready");
  });

  it("mantiene datos visibles durante actualizaciones posteriores sin volver al skeleton", () => {
    let state = createInitialDashboardStoreState("user_1");
    state = dashboardStoreReducer(state, {
      type: "HYDRATE_FROM_SERVER",
      requestId: 1,
      userId: "user_1",
      result: { ok: true, data: makeDashboardData(1) },
    });
    assert.equal(deriveDashboardPhase(state, true), "ready");

    // Refresco en segundo plano
    state = dashboardStoreReducer(state, { type: "START_REQUEST", requestId: 2 });
    assert.equal(state.isInitialLoading, false);
    assert.equal(state.isRefreshing, true);
    assert.equal(deriveDashboardPhase(state, true), "ready");
    assert.equal(state.data?.rooms.length, 1);

    // Si falla el refresco, no borra los datos ni cae a empty o skeleton
    state = dashboardStoreReducer(state, {
      type: "RESOLVE_REQUEST",
      requestId: 2,
      result: { ok: false, error: "Timeout" },
    });
    assert.equal(state.isRefreshing, false);
    assert.equal(state.isInitialLoading, false);
    assert.equal(state.data?.rooms.length, 1);
    assert.equal(state.error, "Timeout");
    assert.equal(deriveDashboardPhase(state, true), "ready");
  });

  it("descarta respuestas fuera de orden para evitar que datos antiguos sobrescriban los nuevos", () => {
    let state = createInitialDashboardStoreState("user_1");
    state = dashboardStoreReducer(state, { type: "START_REQUEST", requestId: 1 });
    state = dashboardStoreReducer(state, { type: "START_REQUEST", requestId: 2 });

    // Llega primero la petición 2 (más reciente, 3 salas)
    state = dashboardStoreReducer(state, {
      type: "RESOLVE_REQUEST",
      requestId: 2,
      result: { ok: true, data: makeDashboardData(3) },
    });
    assert.equal(state.data?.rooms.length, 3);

    // Llega tarde la petición 1 (obsoleta, 0 salas): debe ignorarse
    state = dashboardStoreReducer(state, {
      type: "RESOLVE_REQUEST",
      requestId: 1,
      result: { ok: true, data: makeDashboardData(0) },
    });
    assert.equal(state.data?.rooms.length, 3);
    assert.equal(deriveDashboardPhase(state, true), "ready");
  });

  it("invalida peticiones previas y limpia datos al cambiar o cerrar sesión", () => {
    let state = createInitialDashboardStoreState("user_A");
    state = dashboardStoreReducer(state, {
      type: "HYDRATE_FROM_SERVER",
      requestId: 1,
      userId: "user_A",
      result: { ok: true, data: makeDashboardData(2) },
    });

    // Inicia petición para user_A
    state = dashboardStoreReducer(state, { type: "START_REQUEST", requestId: 2 });

    // Cambia sesión a user_B antes de que responda la petición 2
    state = dashboardStoreReducer(state, { type: "SYNC_SESSION", userId: "user_B" });
    assert.equal(state.data, null);
    assert.equal(state.hasLoadedOnce, false);
    assert.equal(state.sessionUserId, "user_B");

    // Respuesta tardía de user_A (requestId 2) debe ignorarse
    state = dashboardStoreReducer(state, {
      type: "RESOLVE_REQUEST",
      requestId: 2,
      result: { ok: true, data: makeDashboardData(2) },
    });
    assert.equal(state.data, null);
  });

  it("verifica que WorkspaceDashboardProvider permanece fuera de Suspense y loading.tsx usa DashboardLoadingSkeleton", () => {
    const rootDir = process.cwd();
    const layoutSource = fs.readFileSync(path.join(rootDir, "app/(workspace)/layout.tsx"), "utf8");
    const providerSource = fs.readFileSync(
      path.join(rootDir, "features/dashboard/components/workspace-dashboard-provider.tsx"),
      "utf8",
    );
    const loadingSource = fs.readFileSync(
      path.join(rootDir, "app/(workspace)/loading.tsx"),
      "utf8",
    );

    const providerIndex = layoutSource.indexOf("<WorkspaceDashboardProvider>");
    const suspenseIndex = layoutSource.indexOf("<Suspense");
    assert.ok(providerIndex !== -1 && suspenseIndex !== -1 && providerIndex < suspenseIndex);
    assert.equal(providerSource.includes("usePathname"), false);
    assert.equal(loadingSource.includes("DashboardLoadingSkeleton"), true);
  });
});
