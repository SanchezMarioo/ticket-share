import "server-only";

import { auth, currentUser } from "@clerk/nextjs/server";
import type { SyncedUserProfile } from "@/features/auth/schemas/clerk-sync.schema";
import {
  ensureCurrentUserSyncedWithDeps,
  type JitSyncResult,
} from "@/features/auth/services/jit-sync-core";
import { convertActiveGuestCookieForCurrentUser } from "@/features/auth/services/guest-session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function syncViaAuthenticatedRpc(profile: SyncedUserProfile): Promise<string> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.rpc("sync_current_user", {
    p_email: profile.email,
    p_display_name: profile.displayName,
    p_short_name: profile.shortName,
    p_avatar_url: profile.avatarUrl,
  });

  if (error || typeof data !== "string" || data.length === 0) {
    throw new Error(error?.message ?? "Failed to synchronize authenticated user via JIT RPC.");
  }

  // Convert any active guest session cookie into this newly synced registered user.
  await convertActiveGuestCookieForCurrentUser(supabase).catch(() => null);

  return data;
}

/**
 * Ensures the currently authenticated Clerk user has an up-to-date internal row in `public.users`.
 * Derives identity strictly from the verified Clerk session and JWT (`auth.jwt()->>'sub'`).
 */
export async function ensureCurrentUserSynced(): Promise<JitSyncResult> {
  return ensureCurrentUserSyncedWithDeps({
    getClerkSession: () => auth(),
    getClerkUser: () => currentUser(),
    syncViaRpc: syncViaAuthenticatedRpc,
  });
}
