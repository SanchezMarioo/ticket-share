import "server-only";

import { auth } from "@clerk/nextjs/server";
import { getAuthenticatedInternalUserIdForClient } from "@/features/auth/services/server-auth";
import { createSupabaseDashboardRepository } from "@/features/dashboard/repositories/dashboard-repository";
import {
  getMyDashboardData,
  type DashboardServiceDeps,
} from "@/features/dashboard/services/dashboard-service";
import type { DashboardData } from "@/features/dashboard/types/dashboard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types/common";

export async function createServerDashboardDeps(): Promise<DashboardServiceDeps | null> {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return null;
  }

  const supabase = createServerSupabaseClient();
  const repo = createSupabaseDashboardRepository(supabase);

  return {
    async getContext() {
      const internalUserId = await getAuthenticatedInternalUserIdForClient(supabase);
      if (!internalUserId) {
        return null;
      }

      return { internalUserId };
    },
    repo,
  };
}

/**
 * Loads dashboard data for an already-verified internal user ID (e.g. from `requireAuthenticatedUser()`).
 * Uses the Clerk-authenticated Supabase client so RLS strictly enforces user isolation.
 */
export async function loadInitialDashboardData(
  internalUserId: string,
): Promise<ActionResult<DashboardData>> {
  const supabase = createServerSupabaseClient();
  const repo = createSupabaseDashboardRepository(supabase);

  return getMyDashboardData({
    getContext: async () => ({ internalUserId }),
    repo,
  });
}
