import {
  syncedUserProfileSchema,
  type ClerkUserPayload,
  type SyncedUserProfile,
} from "@/features/auth/schemas/clerk-sync.schema";

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function selectPrimaryEmail(payload: ClerkUserPayload): string {
  if (payload.primary_email_address_id) {
    const primary = payload.email_addresses.find(
      (entry) => entry.id === payload.primary_email_address_id,
    );
    if (primary) {
      return primary.email_address.trim();
    }
  }

  const first = payload.email_addresses[0];
  if (!first) {
    throw new Error("Clerk user does not contain an email address required by public.users.");
  }

  return first.email_address.trim();
}

export function extractClerkUserProfile(payload: ClerkUserPayload): SyncedUserProfile {
  const email = selectPrimaryEmail(payload);
  const fullName = normalizeText(`${payload.first_name ?? ""} ${payload.last_name ?? ""}`);
  const username = normalizeText(payload.username);
  const emailLocalPart = normalizeText(email.split("@")[0]);

  const rawDisplayName = fullName || username || emailLocalPart || "Usuario";
  const displayName = rawDisplayName.slice(0, 80).trim();

  const rawShortName = normalizeText(payload.first_name) || username || displayName;
  const shortName = rawShortName.slice(0, 24).trim();

  const trimmedAvatar = normalizeText(payload.image_url);
  const avatarUrl = trimmedAvatar.length > 0 ? trimmedAvatar : null;

  return syncedUserProfileSchema.parse({
    email,
    displayName,
    shortName,
    avatarUrl,
  });
}
