"use client";

import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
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
import { PASSWORD_MIN_LENGTH, signUpSchema } from "@/features/auth/schemas/auth-forms.schema";
import { mapAuthError } from "@/features/auth/services/auth-errors";
import { syncAuthenticatedSessionUser } from "@/features/auth/services/sync-client";

export function SignUpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();
  const { signUp, fetchStatus: signUpFetchStatus } = useSignUp();
  const { signIn, fetchStatus: signInFetchStatus } = useSignIn();

  const hasOAuthError = searchParams.get("oauthError") === "1";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(() =>
    hasOAuthError
      ? "No pudimos completar el registro con el proveedor externo. Inténtalo de nuevo."
      : null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isBusy =
    isSubmitting || signUpFetchStatus === "fetching" || signInFetchStatus === "fetching";

  const finalizeAndSync = async () => {
    let syncFailedMessage: string | null = null;

    const { error } = await signUp.finalize({
      navigate: async ({ session, decorateUrl }) => {
        if (session?.currentTask) {
          setFormError("Tu cuenta requiere completar una verificación antes de continuar.");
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
      setFormError(mapAuthError(error, "sign_up").message);
      return;
    }

    if (syncFailedMessage) {
      setFormError(syncFailedMessage);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setFormError(null);
    setFieldErrors({});

    const parsed = signUpSchema.safeParse({
      email,
      password,
      confirmPassword,
    });

    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        email: flattened.email?.[0],
        password: flattened.password?.[0],
        confirmPassword: flattened.confirmPassword?.[0],
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await signUp.password({
        emailAddress: parsed.data.email,
        password: parsed.data.password,
      });

      if (error) {
        setFormError(mapAuthError(error, "sign_up").message);
        return;
      }

      if (signUp.status === "complete") {
        await finalizeAndSync();
        return;
      }

      if (
        signUp.status === "missing_requirements" &&
        signUp.unverifiedFields.includes("email_address")
      ) {
        const { error: sendError } = await signUp.verifications.sendEmailCode();
        if (sendError) {
          setFormError(mapAuthError(sendError, "verify_email").message);
          return;
        }

        router.push("/verify-email");
        return;
      }

      setFormError("Faltan requisitos adicionales para completar tu registro. Inténtalo de nuevo.");
    } catch (error) {
      setFormError(mapAuthError(error, "sign_up").message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOAuth = async (strategy: OAuthProviderStrategy) => {
    if (isBusy) return;
    setFormError(null);

    try {
      // Uses signIn.sso with Clerk transfer flow so existing and new accounts both complete cleanly.
      const { error } = await signIn.sso({
        strategy,
        redirectUrl: "/dashboard",
        redirectCallbackUrl: "/sso-callback",
      });

      if (error) {
        setFormError(mapAuthError(error, "oauth").message);
      }
    } catch (error) {
      setFormError(mapAuthError(error, "oauth").message);
    }
  };

  if (isAuthLoaded && isSignedIn) {
    return (
      <div className="space-y-4">
        <AuthFeedbackAlert
          tone="info"
          message="Ya tienes una sesión iniciada en este navegador. No necesitas crear otra cuenta ahora."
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

  return (
    <div className="space-y-5">
      {formError && <AuthFeedbackAlert tone="error" message={formError} />}

      <OAuthProviderButtons disabled={isBusy} onSelectProvider={handleOAuth} />

      <div className="relative flex items-center py-1">
        <TicketDivider notchBgClass="bg-card" className="my-0 w-full" />
        <span className="bg-card text-muted-foreground absolute left-1/2 -translate-x-1/2 px-3 font-mono text-[11px] tracking-wider uppercase">
          o regístrate con tu correo
        </span>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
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
          autoComplete="new-password"
          placeholder="Mínimo 15 caracteres"
          helperText={`Debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`}
          error={fieldErrors.password}
          disabled={isBusy}
          required
        />

        <AuthField
          name="confirmPassword"
          label="Confirmar contraseña"
          type="password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
          placeholder="Repite la contraseña"
          error={fieldErrors.confirmPassword}
          disabled={isBusy}
          required
        />

        <div id="clerk-captcha" />

        <Button
          type="submit"
          disabled={isBusy}
          className="h-11 w-full cursor-pointer font-semibold"
        >
          {isBusy ? <AuthPendingInline label="Creando cuenta..." /> : "Crear cuenta y verificar"}
        </Button>
      </form>

      <p className="text-muted-foreground text-center text-sm">
        ¿Ya tienes cuenta?{" "}
        <Link
          href="/sign-in"
          className="text-primary focus-visible:ring-ring rounded font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
        >
          Iniciar sesión
        </Link>
      </p>
    </div>
  );
}
