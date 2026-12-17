import type { Metadata } from "next";
import { AuthSplitShell } from "@/features/auth/components/auth-split-shell";
import { RedirectIfAuthenticated } from "@/features/auth/components/redirect-if-authenticated";
import { VerifyEmailForm } from "@/features/auth/components/verify-email-form";

export const metadata: Metadata = {
  title: "Verificar correo — TicketShare",
  description: "Introduce tu código de verificación para activar tu cuenta de TicketShare.",
};

export default function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <RedirectIfAuthenticated searchParams={searchParams}>
      <AuthSplitShell
        stampLabel="Verificación"
        title="Confirma tu correo"
        subtitle="Introduce el código numérico de 6 dígitos para activar tu cuenta y sincronizar tu perfil."
      >
        <VerifyEmailForm />
      </AuthSplitShell>
    </RedirectIfAuthenticated>
  );
}
