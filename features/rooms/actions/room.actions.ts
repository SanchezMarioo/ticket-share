"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  generateGuestSessionSecret,
  hashGuestSessionSecret,
  readGuestSessionSecretFromCookies,
  revokeCurrentGuestSession,
  setGuestSessionCookie,
} from "@/features/auth/services/guest-session";
import { createGuestRoomRepository } from "@/features/rooms/repositories/guest-room-repository";
import {
  joinRoomAsGuestService,
  resolvePublicRoomEntryService,
} from "@/features/rooms/services/guest-room-service";
import { createServerRoomDeps } from "@/features/rooms/services/room-server";
import {
  createRoomInvitationService,
  createRoomService,
  finalizeRoomService,
  joinRoomService,
  lockRoomService,
  revokeRoomInvitationService,
  unlockRoomService,
  updateRoomReviewStatusService,
} from "@/features/rooms/services/room-service";
import type {
  CreatedRoomInvitation,
  GuestJoinFlowResult,
  JoinRoomFlowResult,
  PublicRoomEntryResolved,
} from "@/features/rooms/types/room-domain";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import type { ActionResult } from "@/types/common";

export async function createRoomAction(
  rawInput: unknown,
): Promise<ActionResult<{ roomId: string }>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Debes iniciar sesión para crear una sala." };
  }

  const result = await createRoomService(rawInput, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${result.data.roomId}`);
  }
  return result;
}

export async function joinRoomAction(rawInput: unknown): Promise<ActionResult<JoinRoomFlowResult>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Debes iniciar sesión para entrar en una sala." };
  }

  const result = await joinRoomService(rawInput, deps);
  if (result.ok && result.data.status === "joined") {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${result.data.roomId}`);
  }
  return result;
}

export async function createRoomInvitationAction(
  rawInput: unknown,
): Promise<ActionResult<CreatedRoomInvitation>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await createRoomInvitationService(rawInput, deps);
  if (result.ok) {
    revalidatePath(`/rooms/${result.data.invitation.roomId}`);
  }
  return result;
}

export async function revokeRoomInvitationAction(
  rawInput: unknown,
): Promise<ActionResult<{ revoked: true }>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await revokeRoomInvitationService(rawInput, deps);
  if (
    result.ok &&
    typeof rawInput === "object" &&
    rawInput !== null &&
    "roomId" in rawInput &&
    typeof (rawInput as { roomId: unknown }).roomId === "string"
  ) {
    revalidatePath(`/rooms/${(rawInput as { roomId: string }).roomId}`);
  }
  return result;
}

export async function lockRoomAction(
  roomId: string,
): Promise<ActionResult<{ status: "bloqueada" }>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await lockRoomService({ roomId }, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${roomId}`);
  }
  return result;
}

export async function resolvePublicRoomEntryAction(
  rawInput: unknown,
): Promise<ActionResult<PublicRoomEntryResolved>> {
  const repo = createGuestRoomRepository();
  return resolvePublicRoomEntryService(rawInput, repo);
}

export async function joinRoomAsGuestAction(
  rawInput: unknown,
): Promise<ActionResult<GuestJoinFlowResult>> {
  const hdrs = await headers();
  const forwardedFor = hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const remoteIp = forwardedFor || hdrs.get("x-real-ip")?.trim() || null;

  const existingSecret = await readGuestSessionSecretFromCookies();
  const existingSessionTokenHash = existingSecret ? hashGuestSessionSecret(existingSecret) : null;

  const repo = createGuestRoomRepository();
  const result = await joinRoomAsGuestService(rawInput, {
    repo,
    verifyTurnstile: (token) => verifyTurnstileToken({ token, remoteIp }),
    generateSessionSecret: generateGuestSessionSecret,
    hashSessionSecret: hashGuestSessionSecret,
    existingSessionTokenHash,
  });

  if (!result.ok) {
    return result;
  }

  if (result.data.outcome.status === "joined") {
    if (result.data.newSessionSecret) {
      await setGuestSessionCookie(result.data.newSessionSecret, result.data.expiresAt);
    }
    revalidatePath(`/rooms/${result.data.outcome.roomId}`);
  }

  return { ok: true, data: result.data.outcome };
}

export async function revokeGuestSessionAction(): Promise<ActionResult<{ revoked: boolean }>> {
  const revoked = await revokeCurrentGuestSession();
  return { ok: true, data: { revoked } };
}

export async function unlockRoomAction(
  roomId: string,
  targetStatus: "abierta" | "pendiente_revision" = "abierta",
): Promise<ActionResult<{ status: "abierta" | "pendiente_revision" }>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await unlockRoomService({ roomId, targetStatus }, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${roomId}`);
  }
  return result;
}

export async function updateRoomReviewStatusAction(
  roomId: string,
  targetStatus: "abierta" | "pendiente_revision",
): Promise<ActionResult<{ status: "abierta" | "pendiente_revision" }>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await updateRoomReviewStatusService({ roomId, targetStatus }, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${roomId}`);
  }
  return result;
}

export async function finalizeRoomAction(
  roomId: string,
): Promise<ActionResult<{ snapshotId: string }>> {
  const deps = await createServerRoomDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await finalizeRoomService({ roomId }, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${roomId}`);
    revalidatePath(`/rooms/${roomId}/balance`);
  }
  return result;
}
