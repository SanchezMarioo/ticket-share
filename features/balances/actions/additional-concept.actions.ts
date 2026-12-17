"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  deleteAdditionalConceptService,
  upsertAdditionalConceptService,
} from "@/features/balances/services/additional-concept-service";
import { createServerAdditionalConceptDeps } from "@/features/balances/services/additional-concept-server";
import type { ActionResult } from "@/types/common";

export async function upsertAdditionalConceptAction(
  rawInput: unknown,
): Promise<ActionResult<{ conceptId: string }>> {
  const deps = await createServerAdditionalConceptDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await upsertAdditionalConceptService(rawInput, deps);
  if (result.ok) {
    const roomId =
      typeof rawInput === "object" && rawInput !== null && "roomId" in rawInput
        ? String((rawInput as { roomId?: unknown }).roomId ?? "")
        : "";
    if (z.string().uuid().safeParse(roomId).success) {
      revalidatePath(`/rooms/${roomId}`);
      revalidatePath("/dashboard");
    }
  }

  return result;
}

export async function deleteAdditionalConceptAction(
  rawInput: unknown,
): Promise<ActionResult<{ deleted: true }>> {
  const deps = await createServerAdditionalConceptDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await deleteAdditionalConceptService(rawInput, deps);
  if (result.ok) {
    const roomId =
      typeof rawInput === "object" && rawInput !== null && "roomId" in rawInput
        ? String((rawInput as { roomId?: unknown }).roomId ?? "")
        : "";
    if (z.string().uuid().safeParse(roomId).success) {
      revalidatePath(`/rooms/${roomId}`);
      revalidatePath("/dashboard");
    }
  }

  return result;
}
