"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getActiveGuestSessionContext } from "@/features/auth/services/guest-session";
import { getAuthenticatedInternalUserIdForClient } from "@/features/auth/services/server-auth";
import {
  createSupabaseTicketRepository,
  createTicketAdminOcrAndGuestRepository,
} from "@/features/tickets/repositories/ticket-repository";
import { createServerTicketDeps } from "@/features/tickets/services/ticket-server";
import {
  createTicketService,
  deleteTicketService,
  guestUpsertItemConsumptionService,
  runTicketOcrService,
  saveTicketReviewService,
  setTicketStatusService,
  upsertItemConsumptionService,
} from "@/features/tickets/services/ticket-service";
import type {
  DeleteTicketResult,
  SaveTicketReviewResult,
} from "@/features/tickets/types/ticket-domain";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { structureReceiptTextWithDeepSeek } from "@/services/ai/deepseek-ticket-parser";
import { extractTextWithDeepSeekOcr } from "@/services/ocr/deepseek-ocr-provider";
import type { ActionResult } from "@/types/common";

export async function createTicketAction(
  rawInput: unknown,
): Promise<ActionResult<{ ticketId: string }>> {
  const deps = await createServerTicketDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await createTicketService(rawInput, deps);
  if (result.ok) {
    const roomId =
      typeof rawInput === "object" && rawInput !== null && "roomId" in rawInput
        ? String((rawInput as { roomId?: unknown }).roomId ?? "")
        : "";
    if (z.string().uuid().safeParse(roomId).success) {
      revalidatePath(`/rooms/${roomId}`);
    }
  }
  return result;
}

export async function saveTicketReviewAction(
  rawInput: unknown,
): Promise<ActionResult<SaveTicketReviewResult>> {
  const deps = await createServerTicketDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await saveTicketReviewService(rawInput, deps);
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

export async function setTicketStatusAction(
  rawInput: unknown,
): Promise<ActionResult<{ status: "active" | "ready" | "locked" }>> {
  const deps = await createServerTicketDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await setTicketStatusService(rawInput, deps);
  if (result.ok) {
    const roomId =
      typeof rawInput === "object" && rawInput !== null && "roomId" in rawInput
        ? String((rawInput as { roomId?: unknown }).roomId ?? "")
        : "";
    if (z.string().uuid().safeParse(roomId).success) {
      revalidatePath(`/rooms/${roomId}`);
    }
  }
  return result;
}

export async function deleteTicketAction(
  rawInput: unknown,
): Promise<ActionResult<DeleteTicketResult>> {
  const deps = await createServerTicketDeps();
  if (!deps) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const result = await deleteTicketService(rawInput, deps);
  if (result.ok && result.data.ok) {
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

export async function runTicketOcrAction(rawInput: unknown): Promise<
  ActionResult<{
    extractionId: string;
    extractedItemsCount: number;
    warnings: string[];
  }>
> {
  const hostSupabase = createServerSupabaseClient();
  const internalUserId = await getAuthenticatedInternalUserIdForClient(hostSupabase);
  if (!internalUserId) {
    return { ok: false, error: "Debes iniciar sesión para ejecutar el OCR." };
  }

  const adminRepo = createTicketAdminOcrAndGuestRepository();

  const result = await runTicketOcrService(rawInput, {
    getTicketForHostOcr: (roomId, ticketId) =>
      adminRepo.verifyHostTicketForOcr(hostSupabase, roomId, ticketId),
    downloadPhotoBytes: (storagePath) => adminRepo.downloadPhotoBytes(storagePath),
    setTicketOcrProcessing: (ticketId) => adminRepo.setTicketOcrProcessing(ticketId),
    extractOcrText: (input) => extractTextWithDeepSeekOcr(input),
    structureOcrText: (ocrText, currency, extraWarnings) =>
      structureReceiptTextWithDeepSeek(ocrText, currency, { extraWarnings }),
    recordExtraction: (params) => adminRepo.recordTicketOcrExtraction(params),
  });

  const roomId =
    typeof rawInput === "object" && rawInput !== null && "roomId" in rawInput
      ? String((rawInput as { roomId?: unknown }).roomId ?? "")
      : "";
  if (z.string().uuid().safeParse(roomId).success) {
    revalidatePath(`/rooms/${roomId}`);
  }

  return result;
}

export async function upsertConsumptionAction(
  rawInput: unknown,
): Promise<ActionResult<{ consumptionId: string | null }>> {
  const { isAuthenticated } = await auth();
  const roomId =
    typeof rawInput === "object" && rawInput !== null && "roomId" in rawInput
      ? String((rawInput as { roomId?: unknown }).roomId ?? "")
      : "";

  if (isAuthenticated) {
    const deps = await createServerTicketDeps();
    if (!deps) {
      return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
    }

    const result = await upsertItemConsumptionService(rawInput, deps);
    if (result.ok && z.string().uuid().safeParse(roomId).success) {
      revalidatePath(`/rooms/${roomId}`);
    }
    return result;
  }

  const guestSession = await getActiveGuestSessionContext();
  if (!guestSession) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a entrar en la sala." };
  }

  const adminRepo = createTicketAdminOcrAndGuestRepository();
  const result = await guestUpsertItemConsumptionService(rawInput, {
    sessionTokenHash: guestSession.sessionTokenHash,
    guestUpsert: (params) => adminRepo.guestUpsertItemConsumption(params),
  });

  if (result.ok && z.string().uuid().safeParse(roomId).success) {
    revalidatePath(`/rooms/${roomId}`);
  }
  return result;
}

export async function refreshTicketPhotoUrlAction(
  roomId: string,
  ticketId: string,
): Promise<ActionResult<{ signedUrl: string | null }>> {
  if (
    !z.string().uuid().safeParse(roomId).success ||
    !z.string().uuid().safeParse(ticketId).success
  ) {
    return { ok: false, error: "Identificador de sala o ticket no válido." };
  }

  const { isAuthenticated } = await auth();
  if (isAuthenticated) {
    const supabase = createServerSupabaseClient();
    const internalUserId = await getAuthenticatedInternalUserIdForClient(supabase);
    if (!internalUserId) {
      return { ok: false, error: "Sesión no válida." };
    }
    const repo = createSupabaseTicketRepository(supabase);
    const signedUrl = await repo.getSignedPhotoUrl(roomId, ticketId, false);
    return { ok: true, data: { signedUrl } };
  }

  const guestSession = await getActiveGuestSessionContext();
  if (!guestSession) {
    return { ok: false, error: "Sesión de invitado no válida o caducada." };
  }

  const adminRepo = createTicketAdminOcrAndGuestRepository();
  const signedUrl = await adminRepo.getGuestSignedPhotoUrl(
    guestSession.sessionTokenHash,
    roomId,
    ticketId,
  );
  return { ok: true, data: { signedUrl } };
}
