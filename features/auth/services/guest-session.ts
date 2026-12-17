import "server-only";

import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { z } from "zod";
import { PARTICIPANT_COLOR_TOKENS } from "@/features/profile/schemas/profile.schema";
import { getServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

import {
  GUEST_SESSION_COOKIE_NAME,
  GUEST_SESSION_TTL_DAYS,
  GUEST_SESSION_TTL_MS,
} from "@/features/auth/services/guest-session-constants";

export { GUEST_SESSION_COOKIE_NAME, GUEST_SESSION_TTL_DAYS, GUEST_SESSION_TTL_MS };

const guestSessionContextSchema = z.object({
  valid: z.boolean(),
  session_id: z.string().uuid().optional(),
  guest_identity_id: z.string().uuid().optional(),
  display_name: z.string().optional(),
  short_name: z.string().optional(),
  avatar_color: z.enum(PARTICIPANT_COLOR_TOKENS).optional(),
  expires_at: z.string().optional(),
});

export interface ActiveGuestSession {
  sessionId: string;
  guestIdentityId: string;
  displayName: string;
  shortName: string;
  avatarColor: (typeof PARTICIPANT_COLOR_TOKENS)[number];
  expiresAt: string;
  sessionTokenHash: string;
}

export function generateGuestSessionSecret(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashGuestSessionSecret(secret: string): string {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

export function buildGuestSessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: getServerEnv().NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export async function readGuestSessionSecretFromCookies(): Promise<string | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(GUEST_SESSION_COOKIE_NAME)?.value?.trim();
  return value && value.length >= 16 ? value : null;
}

export async function setGuestSessionCookie(secret: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(GUEST_SESSION_COOKIE_NAME, secret, buildGuestSessionCookieOptions(expiresAt));
}

export async function clearGuestSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(GUEST_SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: getServerEnv().NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getActiveGuestSessionContext(): Promise<ActiveGuestSession | null> {
  const secret = await readGuestSessionSecretFromCookies();
  if (!secret) {
    return null;
  }

  const tokenHash = hashGuestSessionSecret(secret);
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.rpc("get_guest_session_context", {
    p_session_token_hash: tokenHash,
  });

  if (error || !data) {
    return null;
  }

  const parsed = guestSessionContextSchema.safeParse(data);
  if (
    !parsed.success ||
    !parsed.data.valid ||
    !parsed.data.session_id ||
    !parsed.data.guest_identity_id ||
    !parsed.data.display_name ||
    !parsed.data.short_name ||
    !parsed.data.avatar_color ||
    !parsed.data.expires_at
  ) {
    return null;
  }

  return {
    sessionId: parsed.data.session_id,
    guestIdentityId: parsed.data.guest_identity_id,
    displayName: parsed.data.display_name,
    shortName: parsed.data.short_name,
    avatarColor: parsed.data.avatar_color,
    expiresAt: parsed.data.expires_at,
    sessionTokenHash: tokenHash,
  };
}

export async function revokeCurrentGuestSession(): Promise<boolean> {
  const secret = await readGuestSessionSecretFromCookies();
  if (!secret) {
    await clearGuestSessionCookie();
    return false;
  }

  const tokenHash = hashGuestSessionSecret(secret);
  const admin = createAdminSupabaseClient();
  const { data } = await admin.rpc("revoke_guest_session", {
    p_session_token_hash: tokenHash,
  });

  await clearGuestSessionCookie();
  return Boolean(data);
}

/**
 * Converts an active guest session cookie into the currently authenticated Clerk user
 * via `public.convert_guest_to_user`, preserving participations and conflict records.
 */
export async function convertActiveGuestCookieForCurrentUser(
  clerkSupabase: SupabaseClient,
): Promise<{
  attempted: boolean;
  converted: boolean;
  migrated: number;
  merged: number;
  conflicts: number;
}> {
  const secret = await readGuestSessionSecretFromCookies();
  if (!secret) {
    return { attempted: false, converted: false, migrated: 0, merged: 0, conflicts: 0 };
  }

  const { data, error } = await clerkSupabase.rpc("convert_guest_to_user", {
    p_guest_session_secret: secret,
    p_recovery_secret: null,
  });

  if (error || !data || typeof data !== "object") {
    const message = error?.message?.toLowerCase() ?? "";
    if (
      message.includes("invalid or expired guest session") ||
      message.includes("already converted")
    ) {
      await clearGuestSessionCookie();
    }
    return { attempted: true, converted: false, migrated: 0, merged: 0, conflicts: 0 };
  }

  await clearGuestSessionCookie();
  const payload = data as {
    migrated?: number;
    merged?: number;
    conflicts?: number;
  };

  return {
    attempted: true,
    converted: true,
    migrated: typeof payload.migrated === "number" ? payload.migrated : 0,
    merged: typeof payload.merged === "number" ? payload.merged : 0,
    conflicts: typeof payload.conflicts === "number" ? payload.conflicts : 0,
  };
}
