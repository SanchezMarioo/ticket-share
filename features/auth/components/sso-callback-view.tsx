"use client";

import { HandleSSOCallback } from "@clerk/nextjs";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthFeedbackAlert } from "@/features/auth/components/auth-feedback-alert";
import { AuthSplitShell } from "@/features/auth/components/auth-split-shell";
import { syncAuthenticatedSessionUser } from "@/features/auth/services/sync-client";

export function SsoCallbackView() {
  const router = useRouter();
  const [syncError, setSyncError] = useState<string | null>(null);

  return (
    <AuthSplitShell
      stampLabel="Verificación OAuth"
      title="Completando acceso"
      subtitle="Estamos validando tu identidad externa y preparando tu cuenta en TicketShare."
    >
      <div className="space-y-4 py-2">
        {syncError ? (
          <AuthFeedbackAlert tone="error" message={syncError} />
        ) : (
          <div
            role="status"
            aria-live="polite"
            className="border-border bg-background/60 flex items-center gap-3 rounded-xl border px-4 py-4 text-sm"
          >
            <Loader2 className="text-primary size-5 shrink-0 animate-spin" aria-hidden="true" />
            <span className="text-foreground font-medium">Conectando sesión segura...</span>
          </div>
        )}

        <HandleSSOCallback
          navigateToApp={async ({ decorateUrl }) => {
            const syncResult = await syncAuthenticatedSessionUser();
            if (!syncResult.ok) {
              if (syncResult.kind === "account_unavailable") {
                router.replace("/sign-in?authError=internal_identity_unavailable");
                return;
              }
              setSyncError(syncResult.message);
              return;
            }

            const url = decorateUrl("/dashboard");
            if (url.startsWith("http")) {
              window.location.href = url;
            } else {
              router.replace(url);
              router.refresh();
            }
          }}
          navigateToSignIn={() => {
            router.replace("/sign-in?oauthError=1");
          }}
          navigateToSignUp={() => {
            router.replace("/sign-up?oauthError=1");
          }}
        />
      </div>
    </AuthSplitShell>
  );
}
