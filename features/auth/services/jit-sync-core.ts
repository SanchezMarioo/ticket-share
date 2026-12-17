import {
  clerkUserPayloadSchema,
  type SyncedUserProfile,
} from "@/features/auth/schemas/clerk-sync.schema";
import { extractClerkUserProfile } from "@/features/auth/services/clerk-profile";

export type JitSyncResult =
  | { status: "unauthenticated" }
  | { status: "synced"; userId: string; clerkUserId: string; profile: SyncedUserProfile };

export interface JitSyncDeps {
  getClerkSession: () => Promise<{ userId: string | null }>;
  getClerkUser: () => Promise<unknown>;
  syncViaRpc: (profile: SyncedUserProfile) => Promise<string>;
}

export async function ensureCurrentUserSyncedWithDeps(deps: JitSyncDeps): Promise<JitSyncResult> {
  const { userId: clerkUserId } = await deps.getClerkSession();
  if (!clerkUserId) {
    return { status: "unauthenticated" };
  }

  const rawUser = await deps.getClerkUser();
  if (!rawUser || typeof rawUser !== "object") {
    throw new Error("Authenticated Clerk session could not load authoritative user profile.");
  }

  const candidate = rawUser as Record<string, unknown>;
  const parsedUser = clerkUserPayloadSchema.parse({
    id: candidate.id,
    email_addresses: Array.isArray(candidate.emailAddresses)
      ? candidate.emailAddresses.map((entry) => {
          const item = entry as Record<string, unknown>;
          return {
            id: typeof item.id === "string" ? item.id : undefined,
            email_address: item.emailAddress,
          };
        })
      : candidate.email_addresses,
    primary_email_address_id:
      typeof candidate.primaryEmailAddressId === "string"
        ? candidate.primaryEmailAddressId
        : (candidate.primary_email_address_id ?? null),
    first_name:
      typeof candidate.firstName === "string" || candidate.firstName === null
        ? candidate.firstName
        : (candidate.first_name ?? null),
    last_name:
      typeof candidate.lastName === "string" || candidate.lastName === null
        ? candidate.lastName
        : (candidate.last_name ?? null),
    username:
      typeof candidate.username === "string" || candidate.username === null
        ? candidate.username
        : null,
    image_url:
      typeof candidate.imageUrl === "string" || candidate.imageUrl === null
        ? candidate.imageUrl
        : (candidate.image_url ?? null),
  });

  if (parsedUser.id !== clerkUserId) {
    throw new Error("Clerk session user mismatch during JIT synchronization.");
  }

  const profile = extractClerkUserProfile(parsedUser);
  const internalUserId = await deps.syncViaRpc(profile);

  return {
    status: "synced",
    userId: internalUserId,
    clerkUserId: parsedUser.id,
    profile,
  };
}
