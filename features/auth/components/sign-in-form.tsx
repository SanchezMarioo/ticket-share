"use client";

import { useAuth, useSignIn } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { TicketDivider } from "@/components/brand/ticket-motifs";
import { Button } from "@/components/ui/button";
import {
  AuthFeedbackAlert,
  AuthPendingInline,
} from "@/features/auth/components/auth-feedback-alert";
import { AuthField } from "@/features/auth/components/auth-field";
import {
  OAuthProviderButtons,
  type OAuthProviderStrategy,
} from "@/features/auth/components/oauth-provider-buttons";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { signInSchema, verifyCodeSchema } from "@/features/auth/schemas/auth-forms.schema";
import { mapAuthError } from "@/features/auth/services/auth-errors";
import { sanitizePostAuthRedirect } from "@/features/auth/services/auth-routes";
import { syncAuthenticatedSessionUser } from "@/features/auth/services/sync-client";

type VerificationStep = "credentials" | "first_factor_email_code" | "second_factor";
type SecondFactorMode = "email_code" | "totp" | "backup_code";

export function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();
  const { signIn, fetchStatus } = useSignIn();

  const redirectTarget = sanitizePostAuthRedirect(searchParams.get("redirect_url"));
  const initialAuthError = searchParams.get("authError");
  const hasOAuthError = searchParams.get("oauthError") === "1";

  const [step, setStep] = useState<VerificationStep>("credentials");
  const [secondFactorMode, setSecondFactorMode] = useState<SecondFactorMode>("email_code");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
    code?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(() => {
    if (initialAuthError === "internal_identity_unavailable") {
      return "Tu cuenta no está activa o fue eliminada en TicketShare. Cierra sesión para usar otra cuenta.";
    }
    if (hasOAuthError) {
      return "No se completó el inicio de sesión con el proveedor externo. Inténtalo de nuevo.";
    }
    return null;
  });
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isBusy = isSubmitting || fetchStatus === "fetching";

  const finalizeAndSync = async () => {
    let syncFailedMessage: string | null = null;

    const { error } = await signIn.finalize({
      navigate: async ({ session, decorateUrl }) => {
        if (session?.currentTask) {
          setInfoMessage(
            "Tu cuenta requiere completar una verificación de seguridad antes de continuar.",
          );
          return;
        }

        const syncResult = await syncAuthenticatedSessionUser();
        if (!syncResult.ok) {
          syncFailedMessage = syncResult.message;
          return;
        }

        const url = decorateUrl(redirectTarget);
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
    }
  };

  const handleStatusTransition = async () => {
    if (signIn.status === "complete") {
      await finalizeAndSync();
      return;
    }

    if (signIn.status === "needs_first_factor") {
      const emailCodeSupported = signIn.supportedFirstFactors.some(
        (factor) => factor.strategy === "email_code",
      );
      if (emailCodeSupported) {
        const { error: sendErr } = await signIn.emailCode.sendCode();
        if (sendErr) {
          setFormError(mapAuthError(sendErr, "verify_email").message);
          return;
        }
        setStep("first_factor_email_code");
        setInfoMessage(
          "Hemos enviado un código de verificación a tu correo para confirmar acceso.",
        );
        return;
      }
    }

    if (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust") {
      const hasEmailCode = signIn.supportedSecondFactors.some(
        (factor) => factor.strategy === "email_code",
      );
      const hasTotp = signIn.supportedSecondFactors.some((factor) => factor.strategy === "totp");

      if (hasEmailCode) {
        const { error: sendErr } = await signIn.mfa.sendEmailCode();
        if (sendErr) {
          setFormError(mapAuthError(sendErr, "verify_email").message);
          return;
        }
        setSecondFactorMode("email_code");
        setStep("second_factor");
        setInfoMessage(
          "Por seguridad, introduce el código de verificación que enviamos a tu correo.",
        );
        return;
      }

      if (hasTotp) {
        setSecondFactorMode("totp");
        setStep("second_factor");
        setInfoMessage("Introduce el código temporal de tu aplicación autenticadora.");
        return;
      }

      setSecondFactorMode("backup_code");
      setStep("second_factor");
      setInfoMessage("Introduce uno de tus códigos de respaldo de seguridad.");
      return;
    }

    if (signIn.existingSession) {
      const syncResult = await syncAuthenticatedSessionUser();
      if (!syncResult.ok) {
        setFormError(syncResult.message);
        return;
      }
      router.replace(redirectTarget);
      router.refresh();
      return;
    }

    setFormError("No pudimos completar el inicio de sesión con este método. Inténtalo de nuevo.");
  };

  const handleCredentialsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setFormError(null);
    setInfoMessage(null);
    setFieldErrors({});

    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        email: flattened.email?.[0],
        password: flattened.password?.[0],
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await signIn.password({
        emailAddress: parsed.data.email,
        password: parsed.data.password,
      });

      if (error) {
        setFormError(mapAuthError(error, "sign_in").message);
        return;
      }

      await handleStatusTransition();
    } catch (error) {
      setFormError(mapAuthError(error, "sign_in").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyCodeSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setFormError(null);
    setFieldErrors({});

    const normalizedCode = code.trim();
    if (secondFactorMode === "backup_code") {
      if (normalizedCode.length === 0) {
        setFieldErrors({ code: "Introduce tu código de respaldo." });
        return;
      }
    } else {
      const parsedCode = verifyCodeSchema.safeParse({ code: normalizedCode });
      if (!parsedCode.success) {
        setFieldErrors({ code: parsedCode.error.flatten().fieldErrors.code?.[0] });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      let error = null;

      if (step === "first_factor_email_code") {
        ({ error } = await signIn.emailCode.verifyCode({ code: normalizedCode }));
      } else if (secondFactorMode === "email_code") {
        ({ error } = await signIn.mfa.verifyEmailCode({ code: normalizedCode }));
      } else if (secondFactorMode === "totp") {
        ({ error } = await signIn.mfa.verifyTOTP({ code: normalizedCode }));
      } else {
        ({ error } = await signIn.mfa.verifyBackupCode({ code: normalizedCode }));
      }

      if (error) {
        setFormError(mapAuthError(error, "verify_email").message);
        return;
      }

      await handleStatusTransition();
    } catch (error) {
      setFormError(mapAuthError(error, "verify_email").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOAuth = async (strategy: OAuthProviderStrategy) => {
    if (isBusy) return;
    setFormError(null);
    setInfoMessage(null);

    try {
      const { error } = await signIn.sso({
        strategy,
        redirectUrl: redirectTarget,
        redirectCallbackUrl: "/sso-callback",
      });

      if (error) {
        setFormError(mapAuthError(error, "oauth").message);
      }
    } catch (error) {
      setFormError(mapAuthError(error, "oauth").message);
    }
  };

  const handleExistingSessionSync = async () => {
    if (isBusy) return;
    setFormError(null);
    setIsSubmitting(true);
    try {
      const syncResult = await syncAuthenticatedSessionUser();
      if (!syncResult.ok) {
        setFormError(syncResult.message);
        return;
      }
      router.replace(redirectTarget);
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isAuthLoaded && isSignedIn) {
    return (
      <div className="space-y-4">
        {formError ? (
          <AuthFeedbackAlert tone="error" message={formError} />
        ) : (
          <AuthFeedbackAlert
            tone="info"
            message="Ya tienes una sesión iniciada en este navegador. Puedes ir directamente a tu espacio o cerrar sesión."
          />
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row">
          {!initialAuthError && (
            <Button
              type="button"
              disabled={isBusy}
              onClick={() => void handleExistingSessionSync()}
              className="h-11 flex-1 cursor-pointer font-semibold"
            >
              {isBusy ? <AuthPendingInline label="Preparando cuenta..." /> : "Ir al dashboard"}
            </Button>
          )}
          <SignOutButton className="h-11 flex-1" />
        </div>
      </div>
    );
  }

  if (step !== "credentials") {
    return (
      <form onSubmit={(e) => void handleVerifyCodeSubmit(e)} noValidate className="space-y-4">
        {infoMessage && <AuthFeedbackAlert tone="info" message={infoMessage} />}
        {formError && <AuthFeedbackAlert tone="error" message={formError} />}

        <AuthField
          name="code"
          label={
            secondFactorMode === "backup_code" ? "Código de respaldo" : "Código de verificación"
          }
          value={code}
          onChange={setCode}
          autoComplete="one-time-code"
          inputMode={secondFactorMode === "backup_code" ? "text" : "numeric"}
          placeholder={secondFactorMode === "backup_code" ? "ABCD-EFGH" : "123456"}
          maxLength={secondFactorMode === "backup_code" ? 32 : 6}
          error={fieldErrors.code}
          disabled={isBusy}
          required
        />

        <Button
          type="submit"
          disabled={isBusy}
          className="h-11 w-full cursor-pointer font-semibold"
        >
          {isBusy ? <AuthPendingInline label="Verificando..." /> : "Confirmar acceso"}
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {(step === "first_factor_email_code" || secondFactorMode === "email_code") && (
            <button
              type="button"
              disabled={isBusy}
              onClick={async () => {
                setFormError(null);
                const { error } =
                  step === "first_factor_email_code"
                    ? await signIn.emailCode.sendCode()
                    : await signIn.mfa.sendEmailCode();
                if (error) {
                  setFormError(mapAuthError(error, "verify_email").message);
                } else {
                  setInfoMessage("Hemos enviado un nuevo código a tu correo.");
                }
              }}
              className="text-primary hover:underline disabled:opacity-50"
            >
              Reenviar código
            </button>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              void signIn.reset();
              setCode("");
              setStep("credentials");
              setFormError(null);
              setInfoMessage(null);
            }}
            className="text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50"
          >
            Volver atrás
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-5">
      {formError && <AuthFeedbackAlert tone="error" message={formError} />}
      {infoMessage && <AuthFeedbackAlert tone="info" message={infoMessage} />}

      <OAuthProviderButtons disabled={isBusy} onSelectProvider={handleOAuth} />

      <div className="relative flex items-center py-1">
        <TicketDivider notchBgClass="bg-card" className="my-0 w-full" />
        <span className="bg-card text-muted-foreground absolute left-1/2 -translate-x-1/2 px-3 font-mono text-[11px] tracking-wider uppercase">
          o con tu correo
        </span>
      </div>

      <form onSubmit={(e) => void handleCredentialsSubmit(e)} noValidate className="space-y-4">
        <AuthField
          name="email"
          label="Correo electrónico"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          inputMode="email"
          placeholder="tu@correo.com"
          error={fieldErrors.email}
          disabled={isBusy}
          required
        />

        <AuthField
          name="password"
          label="Contraseña"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="•••••••••••••••"
          error={fieldErrors.password}
          disabled={isBusy}
          required
          labelRight={
            <Link
              href="/forgot-password"
              className="text-primary focus-visible:ring-ring rounded text-xs font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              ¿Olvidaste tu contraseña?
            </Link>
          }
        />

        <Button
          type="submit"
          disabled={isBusy}
          className="h-11 w-full cursor-pointer font-semibold"
        >
          {isBusy ? <AuthPendingInline label="Iniciando sesión..." /> : "Entrar en TicketShare"}
        </Button>
      </form>

      <p className="text-muted-foreground text-center text-sm">
        ¿Todavía no tienes cuenta?{" "}
        <Link
          href="/sign-up"
          className="text-primary focus-visible:ring-ring rounded font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
        >
          Crear cuenta
        </Link>
      </p>
    </div>
  );
}
