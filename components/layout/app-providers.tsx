"use client";

import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DemoWorkspaceProvider } from "@/features/rooms/context/demo-workspace-context";
import { getClientEnv } from "@/lib/env";

export function AppProviders({ children }: { children: ReactNode }) {
  const content = (
    <TooltipProvider delayDuration={250}>
      <DemoWorkspaceProvider>
        {children}
        <Toaster position="bottom-right" richColors />
      </DemoWorkspaceProvider>
    </TooltipProvider>
  );

  const publishableKey = getClientEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  return publishableKey ? (
    <ClerkProvider publishableKey={publishableKey}>{content}</ClerkProvider>
  ) : (
    content
  );
}
