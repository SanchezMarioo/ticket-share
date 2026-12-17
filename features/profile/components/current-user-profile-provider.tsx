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
import type {
  FullUserProfile,
  UserPreferencesRecord,
  UserProfileRecord,
} from "@/features/profile/types/profile";

interface CurrentUserProfileContextValue {
  profile: FullUserProfile | null;
  isLoading: boolean;
  error: string | null;
  refreshProfile: () => Promise<void>;
  applyIdentityUpdate: (user: UserProfileRecord) => void;
  applyPreferencesUpdate: (preferences: UserPreferencesRecord) => void;
}

interface ProfileStoreState {
  sessionUserId: string | null;
  profile: FullUserProfile | null;
  isLoading: boolean;
  error: string | null;
}

type ProfileStoreAction =
  | { type: "SYNC_SESSION"; userId: string | null; isSignedIn: boolean }
  | { type: "START_LOAD" }
  | { type: "RESOLVE_SUCCESS"; profile: FullUserProfile }
  | { type: "RESOLVE_ERROR"; error: string }
  | { type: "UPDATE_IDENTITY"; user: UserProfileRecord }
  | { type: "UPDATE_PREFERENCES"; preferences: UserPreferencesRecord };

function profileReducer(state: ProfileStoreState, action: ProfileStoreAction): ProfileStoreState {
  switch (action.type) {
    case "SYNC_SESSION": {
      if (!action.isSignedIn || !action.userId) {
        return {
          sessionUserId: null,
          profile: null,
          isLoading: false,
          error: null,
        };
      }
      if (state.sessionUserId === action.userId) {
        return state;
      }
      return {
        sessionUserId: action.userId,
        profile: null,
        isLoading: true,
        error: null,
      };
    }
    case "START_LOAD":
      return {
        ...state,
        isLoading: state.profile === null,
        error: null,
      };
    case "RESOLVE_SUCCESS":
      return {
        ...state,
        profile: action.profile,
        isLoading: false,
        error: null,
      };
    case "RESOLVE_ERROR":
      return {
        ...state,
        isLoading: false,
        error: action.error,
      };
    case "UPDATE_IDENTITY":
      return state.profile ? { ...state, profile: { ...state.profile, user: action.user } } : state;
    case "UPDATE_PREFERENCES":
      return state.profile
        ? { ...state, profile: { ...state.profile, preferences: action.preferences } }
        : state;
  }
}

const CurrentUserProfileContext = createContext<CurrentUserProfileContextValue | null>(null);

async function fetchProfileFromApi(
  signal?: AbortSignal,
): Promise<{ ok: true; profile: FullUserProfile } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/profile", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: "No se pudo verificar tu sesión activa." };
      }
      return { ok: false, error: "No pudimos cargar tu perfil desde el servidor." };
    }

    const payload = (await response.json()) as { profile?: FullUserProfile };
    if (!payload.profile) {
      return { ok: false, error: "Respuesta de perfil inesperada." };
    }

    return { ok: true, profile: payload.profile };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, error: "__ABORTED__" };
    }
    return { ok: false, error: "Error de conexión al cargar tu perfil." };
  }
}

export function CurrentUserProfileProvider({ children }: { children: ReactNode }) {
  const { isLoaded: isAuthLoaded, isSignedIn, userId } = useAuth();
  const [state, dispatch] = useReducer(profileReducer, {
    sessionUserId: null,
    profile: null,
    isLoading: true,
    error: null,
  });

  const requestSeqRef = useRef(0);
  const loadedUserIdRef = useRef<string | null>(null);

  const refreshProfile = useCallback(async () => {
    if (!isAuthLoaded || !isSignedIn) {
      return;
    }

    const requestId = ++requestSeqRef.current;
    dispatch({ type: "START_LOAD" });
    const result = await fetchProfileFromApi();
    if (requestId !== requestSeqRef.current || (!result.ok && result.error === "__ABORTED__")) {
      return;
    }

    if (result.ok) {
      dispatch({ type: "RESOLVE_SUCCESS", profile: result.profile });
    } else {
      dispatch({ type: "RESOLVE_ERROR", error: result.error });
    }
  }, [isAuthLoaded, isSignedIn]);

  useEffect(() => {
    if (!isAuthLoaded) {
      return;
    }

    if (!isSignedIn || !userId) {
      loadedUserIdRef.current = null;
      requestSeqRef.current += 1;
      dispatch({ type: "SYNC_SESSION", userId: null, isSignedIn: false });
      return;
    }

    if (loadedUserIdRef.current === userId) {
      return;
    }

    loadedUserIdRef.current = userId;
    const controller = new AbortController();
    const requestId = ++requestSeqRef.current;
    dispatch({ type: "SYNC_SESSION", userId, isSignedIn: true });

    void fetchProfileFromApi(controller.signal).then((result) => {
      if (
        controller.signal.aborted ||
        requestId !== requestSeqRef.current ||
        (!result.ok && result.error === "__ABORTED__")
      ) {
        return;
      }
      if (result.ok) {
        dispatch({ type: "RESOLVE_SUCCESS", profile: result.profile });
      } else {
        dispatch({ type: "RESOLVE_ERROR", error: result.error });
      }
    });

    return () => {
      controller.abort();
    };
  }, [isAuthLoaded, isSignedIn, userId]);

  const applyIdentityUpdate = useCallback((user: UserProfileRecord) => {
    dispatch({ type: "UPDATE_IDENTITY", user });
  }, []);

  const applyPreferencesUpdate = useCallback((preferences: UserPreferencesRecord) => {
    dispatch({ type: "UPDATE_PREFERENCES", preferences });
  }, []);

  const value = useMemo<CurrentUserProfileContextValue>(
    () => ({
      profile: state.profile,
      isLoading: state.isLoading,
      error: state.error,
      refreshProfile,
      applyIdentityUpdate,
      applyPreferencesUpdate,
    }),
    [
      state.profile,
      state.isLoading,
      state.error,
      refreshProfile,
      applyIdentityUpdate,
      applyPreferencesUpdate,
    ],
  );

  return (
    <CurrentUserProfileContext.Provider value={value}>
      {children}
    </CurrentUserProfileContext.Provider>
  );
}

export function useCurrentUserProfile() {
  const ctx = useContext(CurrentUserProfileContext);
  if (!ctx) {
    throw new Error("useCurrentUserProfile must be used within CurrentUserProfileProvider");
  }
  return ctx;
}
