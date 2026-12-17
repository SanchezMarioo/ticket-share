"use client";

import { useAuth } from "@clerk/nextjs";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import {
  createInitialDashboardStoreState,
  dashboardStoreReducer,
  deriveDashboardPhase,
  type DashboardLoadPhase,
} from "@/features/dashboard/services/dashboard-state";
import type { DashboardData } from "@/features/dashboard/types/dashboard";
import type { ActionResult } from "@/types/common";

interface WorkspaceDashboardContextValue {
  dashboard: DashboardData | null;
  phase: DashboardLoadPhase;
  isLoading: boolean;
  isInitialLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  refreshDashboard: () => Promise<ActionResult<DashboardData>>;
  hydrateFromServer: (result: ActionResult<DashboardData>) => void;
}

const WorkspaceDashboardContext = createContext<WorkspaceDashboardContextValue | null>(null);

async function fetchDashboardFromApi(signal?: AbortSignal): Promise<ActionResult<DashboardData>> {
  try {
    const response = await fetch("/api/dashboard", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: "No se pudo verificar tu sesión activa." };
      }
      return {
        ok: false,
        error: "No pudimos cargar tu resumen real desde Supabase. Inténtalo de nuevo.",
      };
    }

    const payload = (await response.json()) as { dashboard?: DashboardData };
    if (!payload.dashboard) {
      return { ok: false, error: "La respuesta del servidor no contiene datos del dashboard." };
    }

    return { ok: true, data: payload.dashboard };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, error: "__ABORTED__" };
    }
    return {
      ok: false,
      error: "Error de conexión al consultar tus salas en Supabase.",
    };
  }
}

export function WorkspaceDashboardProvider({ children }: { children: ReactNode }) {
  const { isLoaded: isAuthLoaded, isSignedIn, userId } = useAuth();
  const normalizedUserId = isAuthLoaded ? (isSignedIn ? (userId ?? null) : null) : null;

  const [state, dispatch] = useReducer(
    dashboardStoreReducer,
    normalizedUserId,
    createInitialDashboardStoreState,
  );

  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isAuthLoaded) {
      return;
    }

    if (state.sessionUserId !== normalizedUserId) {
      abortControllerRef.current?.abort();
      requestSeqRef.current += 1;
      dispatch({ type: "SYNC_SESSION", userId: normalizedUserId });
    }
  }, [isAuthLoaded, normalizedUserId, state.sessionUserId]);

  const hydrateFromServer = useCallback(
    (result: ActionResult<DashboardData>) => {
      abortControllerRef.current?.abort();
      const nextId = ++requestSeqRef.current;
      dispatch({
        type: "HYDRATE_FROM_SERVER",
        requestId: nextId,
        userId: normalizedUserId,
        result,
      });
    },
    [normalizedUserId],
  );

  const refreshDashboard = useCallback(async (): Promise<ActionResult<DashboardData>> => {
    if (isAuthLoaded && !isSignedIn) {
      return { ok: false, error: "Debes iniciar sesión para cargar tu dashboard." };
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestId = ++requestSeqRef.current;

    dispatch({ type: "START_REQUEST", requestId });

    const result = await fetchDashboardFromApi(controller.signal);

    if (
      !isMountedRef.current ||
      controller.signal.aborted ||
      (!result.ok && result.error === "__ABORTED__")
    ) {
      return { ok: false, error: "Actualización cancelada." };
    }

    dispatch({ type: "RESOLVE_REQUEST", requestId, result });
    return result;
  }, [isAuthLoaded, isSignedIn]);

  // Populate sidebar summary when entering workspace via non-dashboard routes (e.g. /rooms/new).
  useEffect(() => {
    if (!isAuthLoaded || !isSignedIn) {
      return;
    }
    if (
      window.location.pathname.startsWith("/dashboard") ||
      state.hasLoadedOnce ||
      state.isInitialLoading
    ) {
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current?.abort();
    abortControllerRef.current = controller;
    const requestId = ++requestSeqRef.current;

    dispatch({ type: "START_REQUEST", requestId });

    void fetchDashboardFromApi(controller.signal).then((result) => {
      if (
        !isMountedRef.current ||
        controller.signal.aborted ||
        (!result.ok && result.error === "__ABORTED__")
      ) {
        return;
      }
      dispatch({ type: "RESOLVE_REQUEST", requestId, result });
    });

    return () => {
      controller.abort();
    };
  }, [isAuthLoaded, isSignedIn, state.hasLoadedOnce, state.isInitialLoading]);

  const phase = useMemo(() => deriveDashboardPhase(state, isAuthLoaded), [state, isAuthLoaded]);

  const value = useMemo<WorkspaceDashboardContextValue>(
    () => ({
      dashboard: state.data,
      phase,
      isLoading: state.isInitialLoading,
      isInitialLoading: state.isInitialLoading,
      isRefreshing: state.isRefreshing,
      error: state.error,
      refreshDashboard,
      hydrateFromServer,
    }),
    [
      state.data,
      state.isInitialLoading,
      state.isRefreshing,
      state.error,
      phase,
      refreshDashboard,
      hydrateFromServer,
    ],
  );

  return (
    <WorkspaceDashboardContext.Provider value={value}>
      {children}
    </WorkspaceDashboardContext.Provider>
  );
}

export function useOptionalWorkspaceDashboard(): WorkspaceDashboardContextValue | null {
  return useContext(WorkspaceDashboardContext);
}

export function useWorkspaceDashboard(): WorkspaceDashboardContextValue {
  const ctx = useContext(WorkspaceDashboardContext);
  if (!ctx) {
    throw new Error("useWorkspaceDashboard debe usarse dentro de WorkspaceDashboardProvider.");
  }
  return ctx;
}
