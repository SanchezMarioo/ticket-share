import type { DashboardData } from "@/features/dashboard/types/dashboard";
import type { ActionResult } from "@/types/common";

export type DashboardLoadPhase =
  "initializing_auth" | "loading_initial" | "ready" | "empty" | "error";

export interface DashboardStoreState {
  sessionUserId: string | null;
  data: DashboardData | null;
  hasLoadedOnce: boolean;
  isInitialLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  activeRequestId: number;
}

export type DashboardStoreAction =
  | { type: "SYNC_SESSION"; userId: string | null }
  | { type: "START_REQUEST"; requestId: number }
  | { type: "RESOLVE_REQUEST"; requestId: number; result: ActionResult<DashboardData> }
  | {
      type: "HYDRATE_FROM_SERVER";
      requestId: number;
      userId: string | null;
      result: ActionResult<DashboardData>;
    };

export function createInitialDashboardStoreState(
  sessionUserId: string | null = null,
): DashboardStoreState {
  return {
    sessionUserId,
    data: null,
    hasLoadedOnce: false,
    isInitialLoading: false,
    isRefreshing: false,
    error: null,
    activeRequestId: 0,
  };
}

export function dashboardStoreReducer(
  state: DashboardStoreState,
  action: DashboardStoreAction,
): DashboardStoreState {
  switch (action.type) {
    case "SYNC_SESSION": {
      if (state.sessionUserId === action.userId) {
        return state;
      }

      // Session changed or signed out: invalidate in-flight requests and clear stale user data.
      return {
        sessionUserId: action.userId,
        data: null,
        hasLoadedOnce: false,
        isInitialLoading: false,
        isRefreshing: false,
        error: null,
        activeRequestId: state.activeRequestId + 1,
      };
    }

    case "START_REQUEST": {
      const hasData = state.data !== null;
      return {
        ...state,
        activeRequestId: action.requestId,
        isInitialLoading: !hasData,
        isRefreshing: hasData,
        error: hasData ? state.error : null,
      };
    }

    case "RESOLVE_REQUEST": {
      // Ignore stale or aborted responses from superseded requests.
      if (action.requestId !== state.activeRequestId) {
        return state;
      }

      if (action.result.ok) {
        return {
          ...state,
          data: action.result.data,
          hasLoadedOnce: true,
          isInitialLoading: false,
          isRefreshing: false,
          error: null,
        };
      }

      return {
        ...state,
        hasLoadedOnce: true,
        isInitialLoading: false,
        isRefreshing: false,
        error: action.result.error,
      };
    }

    case "HYDRATE_FROM_SERVER": {
      const sessionChanged =
        action.userId !== null &&
        state.sessionUserId !== null &&
        state.sessionUserId !== action.userId;
      const baseData = sessionChanged ? null : state.data;

      if (action.result.ok) {
        return {
          sessionUserId: action.userId ?? state.sessionUserId,
          data: action.result.data,
          hasLoadedOnce: true,
          isInitialLoading: false,
          isRefreshing: false,
          error: null,
          activeRequestId: action.requestId,
        };
      }

      return {
        sessionUserId: action.userId ?? state.sessionUserId,
        data: baseData,
        hasLoadedOnce: true,
        isInitialLoading: false,
        isRefreshing: false,
        error: action.result.error,
        activeRequestId: action.requestId,
      };
    }
  }
}

/**
 * Derives an unambiguous UI phase without ever overlapping skeleton, empty state, and error state.
 */
export function deriveDashboardPhase(
  state: DashboardStoreState,
  isAuthLoaded: boolean,
): DashboardLoadPhase {
  if (state.data !== null) {
    return state.data.rooms.length > 0 ? "ready" : "empty";
  }

  if (!isAuthLoaded && !state.hasLoadedOnce) {
    return "initializing_auth";
  }

  if (state.isInitialLoading) {
    return "loading_initial";
  }

  if (state.error !== null) {
    return "error";
  }

  if (!state.hasLoadedOnce) {
    return "loading_initial";
  }

  return "error";
}
