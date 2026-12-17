import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitShell } from "@/features/auth/components/auth-split-shell";
import { RedirectIfAuthenticated } from "@/features/auth/components/redirect-if-authenticated";
import { SignUpForm } from "@/features/auth/components/sign-up-form";

export const metadata: Metadata = {
  title: "Crear cuenta — TicketShare",
  description: "Regístrate en TicketShare para compartir gastos por consumo real.",
};

export default function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <RedirectIfAuthenticated searchParams={searchParams}>
      <AuthSplitShell
        stampLabel="Registro"
        title="Crea tu cuenta"
        subtitle="Empieza a repartir cenas, compras y viajes según lo que consuma cada persona."
      >
        <Suspense fallback={null}>
          <SignUpForm />
        </Suspense>
      </AuthSplitShell>
    </RedirectIfAuthenticated>
  );
}
