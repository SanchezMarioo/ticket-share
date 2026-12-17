"use client";

import { useAuth, useSignIn } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  AuthFeedbackAlert,
  AuthPendingInline,
} from "@/features/auth/components/auth-feedback-alert";
import { AuthField } from "@/features/auth/components/auth-field";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import {
  PASSWORD_MIN_LENGTH,
  forgotPasswordRequestSchema,
  forgotPasswordResetSchema,
} from "@/features/auth/schemas/auth-forms.schema";
import { isNetworkAuthError, mapAuthError } from "@/features/auth/services/auth-errors";
import { syncAuthenticatedSessionUser } from "@/features/auth/services/sync-client";

type RecoveryStep = "request" | "reset" | "completed";

export function ForgotPasswordForm() {
  const router = useRouter();
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();
  const { signIn, fetchStatus } = useSignIn();

  const [step, setStep] = useState<RecoveryStep>("request");
  const [hasRealChallenge, setHasRealChallenge] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    code?: string;
    newPassword?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isBusy = isSubmitting || fetchStatus === "fetching";

  const handleRequestSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setFormError(null);
    setInfoMessage(null);
    setFieldErrors({});

    const parsed = forgotPasswordRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldErrors({ email: parsed.error.flatten().fieldErrors.email?.[0] });
      return;
    }

    setIsSubmitting(true);
    try {
      const { error: createError } = await signIn.create({
        identifier: parsed.data.email,
      });

      if (createError) {
        if (isNetworkAuthError(createError)) {
          setFormError(mapAuthError(createError, "forgot_password").message);
          return;
        }

        // Preserve email privacy: advance with identical neutral copy when identifier is not found.
        const rawCode = (createError as { code?: string }).code;
        if (rawCode === "too_many_requests" || rawCode === "rate_limit_exceeded") {
          setFormError(mapAuthError(createError, "forgot_password").message);
          return;
        }

        setHasRealChallenge(false);
        setStep("reset");
        setInfoMessage(
          "Si el correo está registrado en TicketShare, recibirás un código de verificación de 6 dígitos.",
        );
        return;
      }

      const { error: sendError } = await signIn.resetPasswordEmailCode.sendCode();
      if (sendError) {
        if (isNetworkAuthError(sendError)) {
          setFormError(mapAuthError(sendError, "forgot_password").message);
          return;
        }
        const rawSendCode = (sendError as { code?: string }).code;
        if (rawSendCode === "too_many_requests" || rawSendCode === "rate_limit_exceeded") {
          setFormError(mapAuthError(sendError, "forgot_password").message);
          return;
        }
      }

      setHasRealChallenge(!sendError);
      setStep("reset");
      setInfoMessage(
        "Si el correo está registrado en TicketShare, recibirás un código de verificación de 6 dígitos.",
      );
    } catch (error) {
      setFormError(mapAuthError(error, "forgot_password").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setFormError(null);
    setInfoMessage(null);
    setFieldErrors({});

    const parsed = forgotPasswordResetSchema.safeParse({
      code,
      newPassword,
      confirmPassword,
    });

    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        code: flattened.code?.[0],
        newPassword: flattened.newPassword?.[0],
        confirmPassword: flattened.confirmPassword?.[0],
      });
      return;
    }

    if (!hasRealChallenge) {
      setFormError("El código de verificación no es correcto o ha caducado.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (signIn.status !== "needs_new_password") {
        const { error: verifyError } = await signIn.resetPasswordEmailCode.verifyCode({
          code: parsed.data.code,
        });

        if (verifyError) {
          setFormError(mapAuthError(verifyError, "verify_email").message);
          return;
        }
      }

      const { error: submitError } = await signIn.resetPasswordEmailCode.submitPassword({
        password: parsed.data.newPassword,
      });

      if (submitError) {
        setFormError(mapAuthError(submitError, "reset_password").message);
        return;
      }

      setCode("");
      setNewPassword("");
      setConfirmPassword("");
      setStep("completed");
    } catch (error) {
      setFormError(mapAuthError(error, "reset_password").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEnterDashboard = async () => {
    if (isBusy) return;
    setFormError(null);
    setIsSubmitting(true);

    try {
      if (signIn.status === "complete") {
        let syncFailedMessage: string | null = null;
        const { error } = await signIn.finalize({
          navigate: async ({ session, decorateUrl }) => {
            if (session?.currentTask) {
              router.replace("/sign-in");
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
          setFormError(mapAuthError(error, "sign_in").message);
          return;
        }
        if (syncFailedMessage) {
          setFormError(syncFailedMessage);
          return;
        }
      } else {
        await signIn.reset();
        router.replace("/sign-in");
      }
    } catch (error) {
      setFormError(mapAuthError(error, "sign_in").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isAuthLoaded && isSignedIn && step === "request") {
    return (
      <div className="space-y-4">
        <AuthFeedbackAlert
          tone="info"
          message="Ya tienes una sesión iniciada en este navegador. Cierra sesión si quieres recuperar el acceso de otra cuenta."
        />
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Button
            type="button"
            onClick={() => router.replace("/dashboard")}
            className="h-11 flex-1 cursor-pointer font-semibold"
          >
            Ir al dashboard
          </Button>
          <SignOutButton className="h-11 flex-1" />
        </div>
      </div>
    );
  }

  if (step === "completed") {
    return (
      <div className="space-y-5">
        <AuthFeedbackAlert
          tone="success"
          title="Contraseña actualizada"
          message="Tu nueva contraseña ya está guardada. Puedes volver a iniciar sesión o entrar directamente a tu cuenta."
        />

        {formError && <AuthFeedbackAlert tone="error" message={formError} />}

        <div className="flex flex-col gap-2.5">
          {signIn.status === "complete" && (
            <Button
              type="button"
              disabled={isBusy}
              onClick={() => void handleEnterDashboard()}
              className="h-11 w-full cursor-pointer font-semibold"
            >
              {isBusy ? (
                <AuthPendingInline label="Preparando cuenta..." />
              ) : (
                "Continuar al dashboard"
              )}
            </Button>
          )}

          <Button
            type="button"
            variant={signIn.status === "complete" ? "outline" : "default"}
            disabled={isBusy}
            onClick={() => {
              void signIn.reset();
              router.push("/sign-in");
            }}
            className="h-11 w-full cursor-pointer font-semibold"
          >
            Volver a iniciar sesión
          </Button>
        </div>
      </div>
    );
  }

  if (step === "reset") {
    return (
      <form onSubmit={(e) => void handleResetSubmit(e)} noValidate className="space-y-4">
        {infoMessage && <AuthFeedbackAlert tone="info" message={infoMessage} />}
        {formError && <AuthFeedbackAlert tone="error" message={formError} />}

        <AuthField
          name="code"
          label="Código de verificación"
          value={code}
          onChange={setCode}
          autoComplete="one-time-code"
          inputMode="numeric"
          placeholder="123456"
          maxLength={6}
          error={fieldErrors.code}
          disabled={isBusy}
          required
        />

        <AuthField
          name="newPassword"
          label="Nueva contraseña"
          type="password"
          value={newPassword}
          onChange={setNewPassword}
          autoComplete="new-password"
          placeholder="Mínimo 15 caracteres"
          helperText={`Debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`}
          error={fieldErrors.newPassword}
          disabled={isBusy}
          required
        />

        <AuthField
          name="confirmPassword"
          label="Confirmar nueva contraseña"
          type="password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
          placeholder="Repite la nueva contraseña"
          error={fieldErrors.confirmPassword}
          disabled={isBusy}
          required
        />

        <Button
          type="submit"
          disabled={isBusy}
          className="h-11 w-full cursor-pointer font-semibold"
        >
          {isBusy ? <AuthPendingInline label="Actualizando contraseña..." /> : "Guardar contraseña"}
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            disabled={isBusy}
            onClick={async () => {
              setFormError(null);
              if (hasRealChallenge) {
                const { error } = await signIn.resetPasswordEmailCode.sendCode();
                if (error && isNetworkAuthError(error)) {
                  setFormError(mapAuthError(error, "forgot_password").message);
                  return;
                }
              }
              setInfoMessage("Si el correo está registrado, hemos enviado un nuevo código.");
            }}
            className="text-primary cursor-pointer font-medium hover:underline disabled:opacity-50"
          >
            Reenviar código
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              void signIn.reset();
              setStep("request");
              setCode("");
              setNewPassword("");
              setConfirmPassword("");
              setFormError(null);
              setInfoMessage(null);
            }}
            className="text-muted-foreground hover:text-foreground cursor-pointer hover:underline disabled:opacity-50"
          >
            Usar otro correo
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-5">
      {formError && <AuthFeedbackAlert tone="error" message={formError} />}

      <form onSubmit={(e) => void handleRequestSubmit(e)} noValidate className="space-y-4">
        <AuthField
          name="email"
          label="Correo electrónico"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          inputMode="email"
          placeholder="tu@correo.com"
          helperText="Te enviaremos un código de 6 dígitos si existe una cuenta con este correo."
          error={fieldErrors.email}
          disabled={isBusy}
          required
        />

        <Button
          type="submit"
          disabled={isBusy}
          className="h-11 w-full cursor-pointer font-semibold"
        >
          {isBusy ? (
            <AuthPendingInline label="Enviando código..." />
          ) : (
            "Enviar código de recuperación"
          )}
        </Button>
      </form>

      <p className="text-muted-foreground text-center text-sm">
        ¿Recordaste tu contraseña?{" "}
        <Link
          href="/sign-in"
          className="text-primary focus-visible:ring-ring rounded font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
        >
          Volver al inicio de sesión
        </Link>
      </p>
    </div>
  );
}
