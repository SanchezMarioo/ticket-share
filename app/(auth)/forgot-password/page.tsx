import type { Metadata } from "next";
import { AuthSplitShell } from "@/features/auth/components/auth-split-shell";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { RedirectIfAuthenticated } from "@/features/auth/components/redirect-if-authenticated";

export const metadata: Metadata = {
  title: "Recuperar contraseña — TicketShare",
  description: "Solicita un código de verificación para restablecer tu contraseña en TicketShare.",
};

export default function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <RedirectIfAuthenticated searchParams={searchParams}>
      <AuthSplitShell
        stampLabel="Recuperación"
        title="Recupera tu acceso"
        subtitle="Te ayudaremos a restablecer tu contraseña mediante un código enviado a tu correo."
      >
        <ForgotPasswordForm />
      </AuthSplitShell>
    </RedirectIfAuthenticated>
  );
}
