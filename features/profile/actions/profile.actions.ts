"use server";

import { revalidatePath } from "next/cache";
import { createServerProfileDeps } from "@/features/profile/services/profile-server";
import {
  updateMyProfileIdentity,
  updateMyUserPreferences,
} from "@/features/profile/services/profile-service";
import type { UserPreferencesRecord, UserProfileRecord } from "@/features/profile/types/profile";
import type { ActionResult } from "@/types/common";

export async function updateMyProfileIdentityAction(
  rawInput: unknown,
): Promise<ActionResult<UserProfileRecord>> {
  const deps = await createServerProfileDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await updateMyProfileIdentity(rawInput, deps);
  if (result.ok) {
    revalidatePath("/", "layout");
    revalidatePath("/dashboard");
  }
  return result;
}

export async function updateMyPreferencesAction(
  rawInput: unknown,
): Promise<ActionResult<UserPreferencesRecord>> {
  const deps = await createServerProfileDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await updateMyUserPreferences(rawInput, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
  }
  return result;
}
