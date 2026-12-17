import { Suspense, type ReactNode } from "react";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { WorkspaceDashboardProvider } from "@/features/dashboard/components/workspace-dashboard-provider";
import { CurrentUserProfileProvider } from "@/features/profile/components/current-user-profile-provider";

function WorkspaceLayoutFallback({ children }: { children: ReactNode }) {
  return (
    <div className="bg-background min-h-screen lg:flex">
      <aside className="border-border bg-secondary/75 hidden w-64 shrink-0 border-r lg:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-border bg-card/95 h-14 border-b lg:hidden" />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <CurrentUserProfileProvider>
      <WorkspaceDashboardProvider>
        <Suspense fallback={<WorkspaceLayoutFallback>{children}</WorkspaceLayoutFallback>}>
          <WorkspaceShell>{children}</WorkspaceShell>
        </Suspense>
      </WorkspaceDashboardProvider>
    </CurrentUserProfileProvider>
  );
}
