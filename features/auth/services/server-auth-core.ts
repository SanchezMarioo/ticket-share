export interface InternalIdentityDeps {
  findActiveInternalUserId: () => Promise<string | null>;
  syncCurrentUser: () => Promise<
    { status: "unauthenticated" } | { status: "synced"; userId: string }
  >;
}

/**
 * Pure identity resolution logic: checks for an existing active internal row in `public.users`
 * first, and triggers JIT sync ONLY when missing to avoid redundant writes on every render.
 */
export async function resolveOrSyncInternalUserId(
  deps: InternalIdentityDeps,
): Promise<string | null> {
  const existingId = await deps.findActiveInternalUserId();
  if (existingId) {
    return existingId;
  }

  const synced = await deps.syncCurrentUser();
  if (synced.status !== "synced") {
    return null;
  }

  return synced.userId;
}
