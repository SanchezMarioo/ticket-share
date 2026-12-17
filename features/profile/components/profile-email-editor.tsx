"use client";

import { useReverification, useUser } from "@clerk/nextjs";
import { Mail, PencilLine } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AuthFeedbackAlert,
  AuthPendingInline,
} from "@/features/auth/components/auth-feedback-alert";
import { AuthField } from "@/features/auth/components/auth-field";
import { authEmailSchema } from "@/features/auth/schemas/auth-forms.schema";
import { mapAuthError } from "@/features/auth/services/auth-errors";
import { syncAuthenticatedSessionUser } from "@/features/auth/services/sync-client";
import { emailChangeVerifyCodeSchema } from "@/features/profile/schemas/profile.schema";
import { getClientEnv } from "@/lib/env";

interface ProfileEmailEditorProps {
  currentEmail: string;
  onEmailSynced: () => Promise<void>;
}

interface PendingEmailObject {
  id: string;
  emailAddress: string;
  prepareVerification: (params: { strategy: "email_code" }) => Promise<unknown>;
  attemptVerification: (params: { code: string }) => Promise<{
    verification?: { status?: string | null };
  }>;
}

function ClerkEmailEditorInner({ currentEmail, onEmailSynced }: ProfileEmailEditorProps) {
  const { user } = useUser();
  const [isEditing, setIsEditing] = useState(false);
  const [step, setStep] = useState<"input" | "verify">("input");
  const [newEmail, setNewEmail] = useState("");
  const [code, setCode] = useState("");
  const [pendingEmail, setPendingEmail] = useState<PendingEmailObject | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const createEmailWithReverification = useReverification(
    async (emailAddress: string): Promise<PendingEmailObject> => {
      if (!user) throw new Error("No active Clerk user");
      return (await user.createEmailAddress({
        email: emailAddress,
      })) as unknown as PendingEmailObject;
    },
  );

  const setPrimaryEmailWithReverification = useReverification(async (emailAddressId: string) => {
    if (!user) throw new Error("No active Clerk user");
    await user.update({ primaryEmailAddressId: emailAddressId });
  });

  const displayEmail = user?.primaryEmailAddress?.emailAddress ?? currentEmail;

  const resetFlow = () => {
    setIsEditing(false);
    setStep("input");
    setNewEmail("");
    setCode("");
    setPendingEmail(null);
    setFieldError(undefined);
    setFormError(null);
  };

  const handleRequestEmailChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy || !user) return;

    setFieldError(undefined);
    setFormError(null);

    const parsed = authEmailSchema.safeParse(newEmail);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }

    if (parsed.data.toLowerCase() === displayEmail.toLowerCase()) {
      setFieldError("Introduce un correo electrónico distinto al actual.");
      return;
    }

    setIsBusy(true);
    try {
      const created = await createEmailWithReverification(parsed.data);
      if (!created) return;
      await created.prepareVerification({ strategy: "email_code" });
      setPendingEmail(created);
      setStep("verify");
      toast.info("Hemos enviado un código de verificación a tu nuevo correo.");
    } catch (error) {
      setFormError(mapAuthError(error, "verify_email").message);
    } finally {
      setIsBusy(false);
    }
  };

  const handleVerifyEmailChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy || !pendingEmail || !user) return;

    setFieldError(undefined);
    setFormError(null);

    const parsed = emailChangeVerifyCodeSchema.safeParse({ code });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }

    setIsBusy(true);
    try {
      const verified = await pendingEmail.attemptVerification({ code: parsed.data.code });
      if (verified?.verification?.status !== "verified") {
        setFormError("No se pudo verificar el código. Revísalo e inténtalo de nuevo.");
        return;
      }

      await setPrimaryEmailWithReverification(pendingEmail.id);
      await user.reload();

      const syncResult = await syncAuthenticatedSessionUser();
      if (!syncResult.ok) {
        setFormError(syncResult.message);
        return;
      }

      await onEmailSynced();
      toast.success("Correo electrónico verificado y actualizado correctamente.");
      resetFlow();
    } catch (error) {
      setFormError(mapAuthError(error, "verify_email").message);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="border-border bg-background/60 space-y-3 rounded-xl border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-foreground flex items-center gap-1.5 text-sm font-medium">
            <Mail className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
            <span>Correo electrónico</span>
          </p>
          <p className="text-muted-foreground mt-0.5 truncate font-mono text-xs">{displayEmail}</p>
        </div>

        {!isEditing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsEditing(true)}
            className="bg-card h-8 cursor-pointer gap-1.5 text-xs"
          >
            <PencilLine className="size-3.5" aria-hidden="true" />
            <span>Cambiar correo</span>
          </Button>
        )}
      </div>

      {isEditing && step === "input" && (
        <form onSubmit={(e) => void handleRequestEmailChange(e)} noValidate className="space-y-3">
          {formError && <AuthFeedbackAlert tone="error" message={formError} />}
          <AuthField
            name="newEmail"
            label="Nuevo correo electrónico"
            type="email"
            value={newEmail}
            onChange={setNewEmail}
            autoComplete="email"
            inputMode="email"
            placeholder="nuevo@correo.com"
            helperText="Clerk verificará el nuevo correo con un código de 6 dígitos antes de activarlo."
            error={fieldError}
            disabled={isBusy}
            required
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={isBusy} className="cursor-pointer">
              {isBusy ? <AuthPendingInline label="Enviando..." /> : "Enviar código"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isBusy}
              onClick={resetFlow}
              className="cursor-pointer"
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}

      {isEditing && step === "verify" && (
        <form onSubmit={(e) => void handleVerifyEmailChange(e)} noValidate className="space-y-3">
          {formError && <AuthFeedbackAlert tone="error" message={formError} />}
          <p className="text-muted-foreground text-xs">
            Código enviado a <span className="font-mono">{pendingEmail?.emailAddress}</span>
          </p>
          <AuthField
            name="emailVerificationCode"
            label="Código de verificación"
            value={code}
            onChange={setCode}
            autoComplete="one-time-code"
            inputMode="numeric"
            placeholder="123456"
            maxLength={6}
            error={fieldError}
            disabled={isBusy}
            required
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={isBusy} className="cursor-pointer">
              {isBusy ? <AuthPendingInline label="Verificando..." /> : "Confirmar correo"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isBusy}
              onClick={async () => {
                if (!pendingEmail) return;
                setIsBusy(true);
                try {
                  await pendingEmail.prepareVerification({ strategy: "email_code" });
                  toast.info("Nuevo código enviado.");
                } catch (error) {
                  setFormError(mapAuthError(error, "verify_email").message);
                } finally {
                  setIsBusy(false);
                }
              }}
              className="cursor-pointer"
            >
              Reenviar código
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isBusy}
              onClick={resetFlow}
              className="cursor-pointer"
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function ProfileEmailEditor(props: ProfileEmailEditorProps) {
  if (!getClientEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return (
      <div className="border-border bg-background/60 rounded-xl border p-3.5">
        <p className="text-foreground text-sm font-medium">Correo electrónico</p>
        <p className="text-muted-foreground mt-0.5 font-mono text-xs">{props.currentEmail}</p>
      </div>
    );
  }

  return <ClerkEmailEditorInner {...props} />;
}
