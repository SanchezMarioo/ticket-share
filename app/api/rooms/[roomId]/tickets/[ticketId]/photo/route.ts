import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedInternalUserIdForClient } from "@/features/auth/services/server-auth";
import { createSupabaseTicketRepository } from "@/features/tickets/repositories/ticket-repository";
import {
  buildTicketPhotoStoragePath,
  validateTicketPhotoBuffer,
} from "@/features/tickets/services/ticket-photo-validation";
import { mapTicketSqlError } from "@/features/tickets/services/ticket-service";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string; ticketId: string }> },
) {
  const supabase = createServerSupabaseClient();
  const internalUserId = await getAuthenticatedInternalUserIdForClient(supabase);
  if (!internalUserId) {
    return NextResponse.json(
      { ok: false, error: "Debes iniciar sesión para subir fotografías de tickets." },
      { status: 401 },
    );
  }

  const { roomId, ticketId } = await context.params;
  if (
    !z.string().uuid().safeParse(roomId).success ||
    !z.string().uuid().safeParse(ticketId).success
  ) {
    return NextResponse.json(
      { ok: false, error: "Identificadores de sala o ticket no válidos." },
      { status: 400 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "No pudimos leer el archivo adjunto." },
      { status: 400 },
    );
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { ok: false, error: "Selecciona una imagen (JPG, PNG, WebP) o PDF." },
      { status: 400 },
    );
  }

  const bytes = new Uint8Array(await fileEntry.arrayBuffer());
  const validation = validateTicketPhotoBuffer({
    bytes,
    reportedMimeType: fileEntry.type,
    fileName: fileEntry.name,
  });

  if (!validation.ok) {
    return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
  }

  const storagePath = buildTicketPhotoStoragePath({
    roomId,
    ticketId,
    assetUuid: randomUUID(),
    extension: validation.file.extension,
  });

  try {
    const repo = createSupabaseTicketRepository(supabase);

    // Ensure ticket exists and caller is authorized via RLS before uploading
    const existing = await repo.getTicketSummary(roomId, ticketId, true);
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "Ticket no encontrado o sin permisos de anfitrión." },
        { status: 403 },
      );
    }

    await repo.uploadAndAttachPhoto({
      roomId,
      ticketId,
      storagePath,
      bytes,
      mimeType: validation.file.mimeType,
    });

    const signedUrl = await repo.getSignedPhotoUrl(roomId, ticketId, true);
    return NextResponse.json({
      ok: true,
      data: {
        mimeType: validation.file.mimeType,
        sizeBytes: validation.file.sizeBytes,
        signedUrl,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: mapTicketSqlError(error, "No se pudo subir la fotografía del ticket."),
      },
      { status: 400 },
    );
  }
}
