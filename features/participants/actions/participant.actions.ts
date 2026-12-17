"use server";

import { revalidatePath } from "next/cache";
import { getActiveGuestSessionContext } from "@/features/auth/services/guest-session";
import {
  removeOrLeaveParticipantSchema,
  updateOwnConfirmationSchema,
} from "@/features/participants/schemas/participant.schema";
import { createServerParticipantDeps } from "@/features/participants/services/participant-server";
import { createGuestRoomRepository } from "@/features/rooms/repositories/guest-room-repository";
import {
  addManagedParticipantService,
  removeOrLeaveParticipantService,
  transferRoomHostService,
  updateManagedConfirmationService,
  updateManagedParticipantService,
  updateOwnConfirmationService,
} from "@/features/participants/services/participant-service";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import type { ActionResult } from "@/types/common";

function extractRoomId(rawInput: unknown): string | null {
  if (typeof rawInput === "object" && rawInput !== null && "roomId" in rawInput) {
    const val = (rawInput as { roomId: unknown }).roomId;
    return typeof val === "string" ? val : null;
  }
  return null;
}

export async function addManagedParticipantAction(
  rawInput: unknown,
): Promise<ActionResult<RoomParticipantSummary>> {
  const deps = await createServerParticipantDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await addManagedParticipantService(rawInput, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${result.data.roomId}`);
  }
  return result;
}

export async function updateManagedParticipantAction(
  rawInput: unknown,
): Promise<ActionResult<RoomParticipantSummary>> {
  const deps = await createServerParticipantDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await updateManagedParticipantService(rawInput, deps);
  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${result.data.roomId}`);
  }
  return result;
}

export async function updateOwnConfirmationAction(
  rawInput: unknown,
): Promise<ActionResult<{ confirmationStatus: "pending" | "confirmed" }>> {
  const deps = await createServerParticipantDeps();
  if (deps) {
    const result = await updateOwnConfirmationService(rawInput, deps);
    const roomId = extractRoomId(rawInput);
    if (result.ok && roomId) {
      revalidatePath(`/rooms/${roomId}`);
    }
    return result;
  }

  const guestSession = await getActiveGuestSessionContext();
  if (!guestSession) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = updateOwnConfirmationSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Los datos enviados no son válidos.",
    };
  }

  try {
    const repo = createGuestRoomRepository();
    await repo.updateGuestOwnConfirmation({
      sessionTokenHash: guestSession.sessionTokenHash,
      roomId: parsed.data.roomId,
      confirmationStatus: parsed.data.confirmationStatus,
    });
    revalidatePath(`/rooms/${parsed.data.roomId}`);
    return { ok: true, data: { confirmationStatus: parsed.data.confirmationStatus } };
  } catch {
    return { ok: false, error: "No se pudo actualizar tu estado de confirmación." };
  }
}

export async function updateManagedConfirmationAction(
  rawInput: unknown,
): Promise<ActionResult<{ participantId: string; confirmationStatus: "pending" | "confirmed" }>> {
  const deps = await createServerParticipantDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await updateManagedConfirmationService(rawInput, deps);
  const roomId = extractRoomId(rawInput);
  if (result.ok && roomId) {
    revalidatePath(`/rooms/${roomId}`);
  }
  return result;
}

export async function removeOrLeaveParticipantAction(
  rawInput: unknown,
): Promise<ActionResult<{ targetStatus: "left" | "removed"; selfLeft: boolean }>> {
  const deps = await createServerParticipantDeps();
  if (deps) {
    const result = await removeOrLeaveParticipantService(rawInput, deps);
    const roomId = extractRoomId(rawInput);
    if (result.ok && roomId) {
      revalidatePath("/dashboard");
      revalidatePath(`/rooms/${roomId}`);
    }
    return result;
  }

  const guestSession = await getActiveGuestSessionContext();
  if (!guestSession) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = removeOrLeaveParticipantSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Los datos enviados no son válidos.",
    };
  }

  if (parsed.data.targetStatus !== "left") {
    return { ok: false, error: "Solo el anfitrión actual puede expulsar participantes." };
  }

  try {
    const repo = createGuestRoomRepository();
    const detail = await repo.getGuestRoomDetail(guestSession.sessionTokenHash, parsed.data.roomId);
    const selfParticipant = detail?.participants.find(
      (p) =>
        p.id === parsed.data.participantId &&
        p.participant_kind === "guest" &&
        p.guest_identity_id === guestSession.guestIdentityId &&
        p.status === "active",
    );

    if (!selfParticipant) {
      return { ok: false, error: "Solo puedes tramitar tu propia salida voluntaria." };
    }

    await repo.leaveRoomAsGuest({
      sessionTokenHash: guestSession.sessionTokenHash,
      roomId: parsed.data.roomId,
      strategy: parsed.data.strategy,
    });
    revalidatePath(`/rooms/${parsed.data.roomId}`);
    return { ok: true, data: { targetStatus: "left", selfLeft: true } };
  } catch {
    return { ok: false, error: "No se pudo tramitar tu salida de la sala." };
  }
}

export async function transferRoomHostAction(
  rawInput: unknown,
): Promise<ActionResult<{ newHostParticipantId: string }>> {
  const deps = await createServerParticipantDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await transferRoomHostService(rawInput, deps);
  const roomId = extractRoomId(rawInput);
  if (result.ok && roomId) {
    revalidatePath("/dashboard");
    revalidatePath(`/rooms/${roomId}`);
  }
  return result;
}
