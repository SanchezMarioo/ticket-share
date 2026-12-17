import type { Metadata } from "next";
import { Suspense } from "react";
import { SsoCallbackView } from "@/features/auth/components/sso-callback-view";

export const metadata: Metadata = {
  title: "Completando acceso — TicketShare",
  description: "Validación segura del acceso externo en TicketShare.",
};

export default function SsoCallbackPage() {
  return (
    <Suspense fallback={null}>
      <SsoCallbackView />
    </Suspense>
  );
}
