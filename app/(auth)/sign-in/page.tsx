import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitShell } from "@/features/auth/components/auth-split-shell";
import { RedirectIfAuthenticated } from "@/features/auth/components/redirect-if-authenticated";
import { SignInForm } from "@/features/auth/components/sign-in-form";

export const metadata: Metadata = {
  title: "Iniciar sesión — TicketShare",
  description: "Accede a tus salas compartidas, tickets y balances de TicketShare.",
};

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <RedirectIfAuthenticated searchParams={searchParams}>
      <AuthSplitShell
        stampLabel="Acceso"
        title="Entra en tu cuenta"
        subtitle="Retoma tus salas compartidas, revisa consumos y comprueba tu balance."
      >
        <Suspense fallback={null}>
          <SignInForm />
        </Suspense>
      </AuthSplitShell>
    </RedirectIfAuthenticated>
  );
}
