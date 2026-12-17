"use client";

import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getClientEnv } from "@/lib/env";

export function AppProviders({ children }: { children: ReactNode }) {
  const content = (
    <TooltipProvider delayDuration={250}>
      {children}
      <Toaster position="bottom-right" richColors />
    </TooltipProvider>
  );

  const publishableKey = getClientEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  return publishableKey ? (
    <ClerkProvider
      publishableKey={publishableKey}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/dashboard"
      signUpFallbackRedirectUrl="/dashboard"
      afterSignOutUrl="/sign-in"
    >
      {content}
    </ClerkProvider>
  ) : (
    content
  );
}
