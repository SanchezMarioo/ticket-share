import "server-only";

import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ensureCurrentUserSynced } from "@/features/auth/services/jit-sync";
import { resolveOrSyncInternalUserId } from "@/features/auth/services/server-auth-core";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export interface AuthenticatedInternalUser {
  clerkUserId: string;
  internalUserId: string;
}

async function findActiveInternalUserIdFromSupabase(
  supabase: ReturnType<typeof createServerSupabaseClient> = createServerSupabaseClient(),
): Promise<string | null> {
  const { data, error } = await supabase
    .from("users")
    .select("id")
    .is("deleted_at", null)
    .maybeSingle();

  if (error || !data || typeof data.id !== "string") {
    return null;
  }

  return data.id;
}

/**
 * Resolves the active internal `public.users.id` for the current Clerk session,
 * running JIT sync only when missing and returning `null` if unauthenticated or inactive.
 */
export async function getAuthenticatedInternalUserIdForClient(
  supabase: ReturnType<typeof createServerSupabaseClient>,
): Promise<string | null> {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return null;
  }

  try {
    return await resolveOrSyncInternalUserId({
      findActiveInternalUserId: () => findActiveInternalUserIdFromSupabase(supabase),
      syncCurrentUser: () => ensureCurrentUserSynced(),
    });
  } catch {
    return null;
  }
}

/**
 * Builds authenticated `{ getContext, repo }` dependencies for server actions and routes
 * while preserving the caller's Clerk-scoped Supabase client.
 */
export async function createAuthenticatedRepositoryDeps<TRepo>(
  createRepo: (supabase: ReturnType<typeof createServerSupabaseClient>) => TRepo,
): Promise<{
  getContext: () => Promise<{ internalUserId: string } | null>;
  repo: TRepo;
} | null> {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return null;
  }

  const supabase = createServerSupabaseClient();
  const repo = createRepo(supabase);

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
 * Protects private Server Components: requires a verified Clerk session (`auth.protect()`)
 * AND an active internal identity in `public.users` (running JIT sync only if missing).
 * Memoized per request with `React.cache` so nested Server Components reuse the verified identity.
 */
export const requireAuthenticatedUser = cache(async (): Promise<AuthenticatedInternalUser> => {
  const { userId: clerkUserId } = await auth.protect();

  let internalUserId: string | null = null;
  try {
    internalUserId = await resolveOrSyncInternalUserId({
      findActiveInternalUserId: () => findActiveInternalUserIdFromSupabase(),
      syncCurrentUser: () => ensureCurrentUserSynced(),
    });
  } catch {
    redirect("/sign-in?authError=internal_identity_unavailable");
  }

  if (!internalUserId) {
    redirect("/sign-in?authError=internal_identity_unavailable");
  }

  return {
    clerkUserId,
    internalUserId,
  };
});
