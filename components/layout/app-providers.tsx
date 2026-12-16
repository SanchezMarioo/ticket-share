"use client";

import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DemoWorkspaceProvider } from "@/features/rooms/context/demo-workspace-context";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={250}>
      <DemoWorkspaceProvider>
        {children}
        <Toaster position="bottom-right" richColors />
      </DemoWorkspaceProvider>
    </TooltipProvider>
  );
}
