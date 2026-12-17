import { ProtectedWorkspacePage } from "@/features/auth/components/protected-workspace-page";
import { requireAuthenticatedUser } from "@/features/auth/services/server-auth";
import {
  DashboardLoadingSkeleton,
  DashboardView,
} from "@/features/dashboard/components/dashboard-view";
import { loadInitialDashboardData } from "@/features/dashboard/services/dashboard-server";

async function DashboardDataBoundary() {
  const { internalUserId } = await requireAuthenticatedUser();
  const initialResult = await loadInitialDashboardData(internalUserId);
  return <DashboardView initialResult={initialResult} />;
}

export default function DashboardPage() {
  return (
    <ProtectedWorkspacePage fallback={<DashboardLoadingSkeleton />}>
      <DashboardDataBoundary />
    </ProtectedWorkspacePage>
  );
}
