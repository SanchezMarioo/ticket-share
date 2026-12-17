import "server-only";

import { getServerEnv } from "@/lib/env";

export interface TurnstileVerificationResult {
  ok: boolean;
  bypassedInDevelopment?: boolean;
  reason?: "not_configured" | "missing_token" | "verification_failed" | "network_error";
  error?: string;
}

interface TurnstileVerifyResponse {
  success?: boolean;
  "error-codes"?: string[];
}

export interface VerifyTurnstileParams {
  token: string | null | undefined;
  remoteIp?: string | null;
  secretKey?: string;
  nodeEnv?: string;
  fetchImpl?: typeof fetch;
}

const TURNSTILE_VERIFY_ENDPOINT = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Verifies a Cloudflare Turnstile response token strictly on the server.
 * Turnstile is enforced in production (and test suites) and skipped only in local development.
 */
export async function verifyTurnstileToken({
  token,
  remoteIp = null,
  secretKey = getServerEnv().TURNSTILE_SECRET_KEY,
  nodeEnv = process.env.NODE_ENV,
  fetchImpl = fetch,
}: VerifyTurnstileParams): Promise<TurnstileVerificationResult> {
  if (nodeEnv === "development") {
    return { ok: true, bypassedInDevelopment: true };
  }

  if (!secretKey || secretKey.trim().length === 0) {
    return {
      ok: false,
      reason: "not_configured",
      error: "La protección anti-bots (Cloudflare Turnstile) no está configurada en el servidor.",
    };
  }

  const trimmedToken = token?.trim() ?? "";
  if (trimmedToken.length === 0) {
    return {
      ok: false,
      reason: "missing_token",
      error: "Completa la verificación CAPTCHA antes de continuar como invitado.",
    };
  }

  try {
    const body = new URLSearchParams({
      secret: secretKey,
      response: trimmedToken,
    });
    if (remoteIp && remoteIp.trim().length > 0) {
      body.set("remoteip", remoteIp.trim());
    }

    const response = await fetchImpl(TURNSTILE_VERIFY_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        ok: false,
        reason: "network_error",
        error: "No pudimos validar la verificación CAPTCHA. Inténtalo de nuevo.",
      };
    }

    const payload = (await response.json()) as TurnstileVerifyResponse;
    if (payload.success !== true) {
      return {
        ok: false,
        reason: "verification_failed",
        error: "La verificación CAPTCHA no es válida o ha caducado. Inténtalo de nuevo.",
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: "network_error",
      error: "Error de conexión al validar el CAPTCHA. Inténtalo de nuevo.",
    };
  }
}
