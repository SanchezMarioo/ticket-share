import "server-only";

import { auth } from "@clerk/nextjs/server";
import { getAuthenticatedInternalUserIdForClient } from "@/features/auth/services/server-auth";
import { createSupabaseProfileRepository } from "@/features/profile/repositories/profile-repository";
import type { ProfileServiceDeps } from "@/features/profile/services/profile-service";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function createServerProfileDeps(): Promise<ProfileServiceDeps | null> {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return null;
  }

  const supabase = createServerSupabaseClient();
  const repo = createSupabaseProfileRepository(supabase);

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
