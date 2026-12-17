import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAuthenticatedUser } from "@/features/auth/services/server-auth";

async function ProtectedGateInner({ children }: { children: ReactNode }) {
  await requireAuthenticatedUser();
  return <>{children}</>;
}

function WorkspacePageFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-32 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}

export function ProtectedWorkspacePage({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return (
    <Suspense fallback={fallback ?? <WorkspacePageFallback />}>
      <ProtectedGateInner>{children}</ProtectedGateInner>
    </Suspense>
  );
}
