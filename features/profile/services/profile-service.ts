import { ZodError } from "zod";
import {
  updateProfileIdentitySchema,
  updateUserPreferencesSchema,
} from "@/features/profile/schemas/profile.schema";
import type { ProfileRepository } from "@/features/profile/repositories/profile-repository";
import type {
  FullUserProfile,
  UserPreferencesRecord,
  UserProfileRecord,
} from "@/features/profile/types/profile";
import type { ActionResult } from "@/types/common";

export interface AuthenticatedProfileContext {
  internalUserId: string;
}

export interface ProfileServiceDeps {
  getContext: () => Promise<AuthenticatedProfileContext | null>;
  repo: ProfileRepository;
}

function formatZodIssue(error: ZodError): string {
  return error.issues[0]?.message ?? "Los datos introducidos no son válidos.";
}

export async function getMyFullProfile(
  deps: ProfileServiceDeps,
): Promise<ActionResult<FullUserProfile>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para acceder a tu perfil." };
  }

  try {
    const profile = await deps.repo.getProfileByInternalId(ctx.internalUserId);
    return { ok: true, data: profile };
  } catch {
    return {
      ok: false,
      error: "No se pudieron recuperar tus datos de perfil en este momento.",
    };
  }
}

export async function updateMyProfileIdentity(
  rawInput: unknown,
  deps: ProfileServiceDeps,
): Promise<ActionResult<UserProfileRecord>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = updateProfileIdentitySchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const updated = await deps.repo.updateIdentity(ctx.internalUserId, parsed.data);
    return { ok: true, data: updated };
  } catch {
    return {
      ok: false,
      error: "No se pudieron guardar tus datos de identidad. Inténtalo de nuevo.",
    };
  }
}

export async function updateMyUserPreferences(
  rawInput: unknown,
  deps: ProfileServiceDeps,
): Promise<ActionResult<UserPreferencesRecord>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = updateUserPreferencesSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const updated = await deps.repo.upsertPreferences(ctx.internalUserId, parsed.data);
    return { ok: true, data: updated };
  } catch {
    return {
      ok: false,
      error: "No se pudieron guardar tus preferencias. Inténtalo de nuevo.",
    };
  }
}
