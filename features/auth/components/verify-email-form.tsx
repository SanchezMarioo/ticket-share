"use client";

import { useAuth, useSignUp } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  AuthFeedbackAlert,
  AuthPendingInline,
} from "@/features/auth/components/auth-feedback-alert";
import { AuthField } from "@/features/auth/components/auth-field";
import { verifyCodeSchema } from "@/features/auth/schemas/auth-forms.schema";
import { mapAuthError } from "@/features/auth/services/auth-errors";
import { syncAuthenticatedSessionUser } from "@/features/auth/services/sync-client";

export function VerifyEmailForm() {
  const router = useRouter();
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();
  const { signUp, fetchStatus } = useSignUp();

  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isBusy = isSubmitting || fetchStatus === "fetching";

  const hasPendingEmailVerification =
    signUp.status === "missing_requirements" && signUp.unverifiedFields.includes("email_address");

  const finalizeAndSync = async () => {
    let syncFailedMessage: string | null = null;

    const { error } = await signUp.finalize({
      navigate: async ({ session, decorateUrl }) => {
        if (session?.currentTask) {
          setInfoMessage("Tu cuenta requiere completar una tarea adicional de seguridad.");
          return;
        }

        const syncResult = await syncAuthenticatedSessionUser();
        if (!syncResult.ok) {
          syncFailedMessage = syncResult.message;
          return;
        }

        const url = decorateUrl("/dashboard");
        if (url.startsWith("http")) {
          window.location.href = url;
        } else {
          router.replace(url);
          router.refresh();
        }
      },
    });

    if (error) {
      setFormError(mapAuthError(error, "verify_email").message);
      return;
    }

    if (syncFailedMessage) {
      setFormError(syncFailedMessage);
    }
  };

  const handleVerifySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setCodeError(undefined);
    setFormError(null);
    setInfoMessage(null);

    const parsed = verifyCodeSchema.safeParse({ code });
    if (!parsed.success) {
      setCodeError(parsed.error.flatten().fieldErrors.code?.[0]);
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await signUp.verifications.verifyEmailCode({
        code: parsed.data.code,
      });

      if (error) {
        setFormError(mapAuthError(error, "verify_email").message);
        return;
      }

      if (signUp.status === "complete") {
        await finalizeAndSync();
        return;
      }

      setFormError(
        "El correo se verificó, pero faltan datos pendientes para finalizar el registro.",
      );
    } catch (error) {
      setFormError(mapAuthError(error, "verify_email").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendCode = async () => {
    if (isBusy) return;
    setFormError(null);
    setInfoMessage(null);

    setIsSubmitting(true);
    try {
      const { error } = await signUp.verifications.sendEmailCode();
      if (error) {
        setFormError(mapAuthError(error, "verify_email").message);
        return;
      }
      setInfoMessage("Hemos enviado un nuevo código de verificación a tu correo.");
    } catch (error) {
      setFormError(mapAuthError(error, "verify_email").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isAuthLoaded && isSignedIn) {
    return (
      <div className="space-y-4">
        <AuthFeedbackAlert
          tone="success"
          message="Tu correo ya está verificado y tienes una sesión activa."
        />
        <Button
          type="button"
          onClick={() => router.replace("/dashboard")}
          className="h-11 w-full cursor-pointer font-semibold"
        >
          Continuar al dashboard
        </Button>
      </div>
    );
  }

  if (!hasPendingEmailVerification && signUp.status !== "complete") {
    return (
      <div className="space-y-4">
        <AuthFeedbackAlert
          tone="info"
          message="No hay ningún registro pendiente de verificación activo en esta pestaña. Inicia el registro o entra con tu cuenta."
        />
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Button asChild className="h-11 flex-1 font-semibold">
            <Link href="/sign-up">Ir a crear cuenta</Link>
          </Button>
          <Button asChild variant="outline" className="h-11 flex-1">
            <Link href="/sign-in">Iniciar sesión</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleVerifySubmit(e)} noValidate className="space-y-4">
      {infoMessage && <AuthFeedbackAlert tone="info" message={infoMessage} />}
      {formError && <AuthFeedbackAlert tone="error" message={formError} />}

      {signUp.emailAddress && (
        <p className="border-border bg-background/70 text-foreground rounded-lg border px-3.5 py-2.5 text-xs">
          Código enviado a <span className="font-mono font-medium">{signUp.emailAddress}</span>
        </p>
      )}

      <AuthField
        name="code"
        label="Código de verificación"
        value={code}
        onChange={setCode}
        autoComplete="one-time-code"
        inputMode="numeric"
        placeholder="123456"
        maxLength={6}
        helperText="Introduce los 6 dígitos que hemos enviado a tu bandeja de entrada."
        error={codeError}
        disabled={isBusy}
        required
      />

      <Button type="submit" disabled={isBusy} className="h-11 w-full cursor-pointer font-semibold">
        {isBusy ? (
          <AuthPendingInline label="Confirmando código..." />
        ) : (
          "Verificar y entrar a TicketShare"
        )}
      </Button>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleResendCode()}
          className="text-primary cursor-pointer font-medium hover:underline disabled:opacity-50"
        >
          Reenviar código
        </button>

        <button
          type="button"
          disabled={isBusy}
          onClick={() => {
            void signUp.reset();
            router.push("/sign-up");
          }}
          className="text-muted-foreground hover:text-foreground cursor-pointer hover:underline disabled:opacity-50"
        >
          Usar otro correo
        </button>
      </div>
    </form>
  );
}
