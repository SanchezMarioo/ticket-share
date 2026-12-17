import { mapAuthError } from "@/features/auth/services/auth-errors";

export type ClientSyncResult =
  | { ok: true; userId: string }
  | { ok: false; kind: "account_unavailable" | "network" | "unknown"; message: string };

/**
 * Triggers server-side JIT identity synchronization (`POST /api/auth/sync`) after
 * Clerk completes authentication. Never sends client identity identifiers.
 */
export async function syncAuthenticatedSessionUser(
  fetchImpl: typeof fetch = fetch,
): Promise<ClientSyncResult> {
  try {
    const response = await fetchImpl("/api/auth/sync", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
      },
    });

    if (!response.ok) {
      if (response.status === 403) {
        return {
          ok: false,
          kind: "account_unavailable",
          message: "Tu cuenta fue eliminada o no está habilitada para acceder a TicketShare.",
        };
      }

      if (response.status >= 500) {
        return {
          ok: false,
          kind: "network",
          message:
            "No pudimos completar la preparación de tu cuenta en este momento. Inténtalo de nuevo.",
        };
      }

      return {
        ok: false,
        kind: "unknown",
        message: "Tu sesión no pudo validarse. Vuelve a iniciar sesión.",
      };
    }

    const body = (await response.json()) as { userId?: unknown };
    if (typeof body.userId !== "string" || body.userId.length === 0) {
      return {
        ok: false,
        kind: "unknown",
        message: "No recibimos una identidad válida del servidor.",
      };
    }

    return { ok: true, userId: body.userId };
  } catch (error) {
    const mapped = mapAuthError(error, "sync");
    return {
      ok: false,
      kind: mapped.kind === "network" ? "network" : "unknown",
      message: mapped.message,
    };
  }
}
