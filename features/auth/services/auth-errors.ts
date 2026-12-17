import { PASSWORD_MIN_LENGTH } from "@/features/auth/schemas/auth-forms.schema";

export type AuthErrorContext =
  | "sign_in"
  | "sign_up"
  | "verify_email"
  | "forgot_password"
  | "reset_password"
  | "oauth"
  | "sign_out"
  | "sync";

export interface AuthUiError {
  kind:
    "validation" | "auth" | "network" | "rate_limit" | "account_unavailable" | "oauth" | "unknown";
  message: string;
}

function readErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;

  const candidate = error as {
    code?: unknown;
    errors?: Array<{ code?: unknown }>;
  };

  if (typeof candidate.code === "string" && candidate.code.length > 0) {
    return candidate.code;
  }

  if (Array.isArray(candidate.errors) && candidate.errors.length > 0) {
    const firstCode = candidate.errors[0]?.code;
    if (typeof firstCode === "string" && firstCode.length > 0) {
      return firstCode;
    }
  }

  return null;
}

function readErrorMessageText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (!error || typeof error !== "object") return "";

  const candidate = error as { message?: unknown; longMessage?: unknown };
  if (typeof candidate.longMessage === "string") return candidate.longMessage;
  if (typeof candidate.message === "string") return candidate.message;
  return "";
}

export function isNetworkAuthError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof TypeError) return true;

  const candidate = error as { status?: unknown; code?: unknown };
  if (typeof candidate.status === "number" && candidate.status >= 500) {
    return true;
  }

  const text = readErrorMessageText(error).toLowerCase();
  return (
    text.includes("failed to fetch") ||
    text.includes("networkerror") ||
    text.includes("network error") ||
    text.includes("load failed") ||
    text.includes("timeout")
  );
}

/**
 * Maps Clerk/network/sync failures to safe, user-friendly Spanish messages.
 * Never exposes stack traces, SQL errors, or email enumeration in forgot-password.
 */
export function mapAuthError(error: unknown, context: AuthErrorContext): AuthUiError {
  if (isNetworkAuthError(error)) {
    return {
      kind: "network",
      message:
        "No pudimos conectar con el servicio de autenticación. Revisa tu conexión e inténtalo de nuevo.",
    };
  }

  const code = readErrorCode(error);

  if (context === "forgot_password") {
    if (code === "too_many_requests" || code === "rate_limit_exceeded") {
      return {
        kind: "rate_limit",
        message:
          "Has realizado demasiadas solicitudes seguidas. Espera unos minutos e inténtalo de nuevo.",
      };
    }

    return {
      kind: "auth",
      message:
        "No se pudo procesar la solicitud en este momento. Vuelve a intentarlo en unos instantes.",
    };
  }

  switch (code) {
    case "form_password_incorrect":
    case "form_identifier_not_found":
    case "strategy_for_user_invalid":
      return {
        kind: "auth",
        message: "El correo electrónico o la contraseña no son correctos.",
      };

    case "user_locked":
      return {
        kind: "account_unavailable",
        message:
          "El acceso a esta cuenta se ha bloqueado temporalmente por seguridad. Inténtalo de nuevo más tarde.",
      };

    case "too_many_requests":
    case "rate_limit_exceeded":
      return {
        kind: "rate_limit",
        message: "Demasiados intentos seguidos. Espera unos minutos antes de volver a intentarlo.",
      };

    case "form_password_pwned":
      return {
        kind: "validation",
        message:
          "Esta contraseña ha aparecido en filtraciones públicas conocidas. Elige otra distinta.",
      };

    case "form_password_length_too_short":
      return {
        kind: "validation",
        message: `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`,
      };

    case "form_password_validation_failed":
      return {
        kind: "validation",
        message: "La contraseña no cumple los requisitos de seguridad configurados.",
      };

    case "form_identifier_exists":
      return {
        kind: "auth",
        message: "Ya existe una cuenta registrada con ese correo. Prueba a iniciar sesión.",
      };

    case "form_code_incorrect":
    case "verification_failed":
      return {
        kind: "validation",
        message: "El código de verificación no es correcto. Revísalo e inténtalo de nuevo.",
      };

    case "verification_expired":
      return {
        kind: "validation",
        message: "El código de verificación ha caducado. Solicita uno nuevo para continuar.",
      };

    case "session_exists":
      return {
        kind: "auth",
        message: "Ya tienes una sesión iniciada en este navegador.",
      };

    case "external_account_not_found":
    case "oauth_access_denied":
    case "oauth_callback_error":
      return {
        kind: "oauth",
        message: "No se completó el acceso con el proveedor externo. Puedes intentarlo otra vez.",
      };

    default:
      break;
  }

  if (context === "oauth") {
    return {
      kind: "oauth",
      message: "No se pudo completar el acceso con el proveedor externo. Inténtalo de nuevo.",
    };
  }

  if (context === "sign_out") {
    return {
      kind: "unknown",
      message: "No se pudo cerrar la sesión correctamente. Inténtalo de nuevo.",
    };
  }

  if (context === "sync") {
    return {
      kind: "account_unavailable",
      message: "Tu cuenta no está activa o no pudo sincronizarse con TicketShare.",
    };
  }

  if (context === "verify_email") {
    return {
      kind: "validation",
      message:
        "No se pudo verificar el código introducido. Comprueba el código o solicita uno nuevo.",
    };
  }

  return {
    kind: "unknown",
    message: "No se pudo completar la operación. Inténtalo de nuevo en unos instantes.",
  };
}
