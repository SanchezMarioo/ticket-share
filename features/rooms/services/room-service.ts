import crypto from "node:crypto";
import { ZodError } from "zod";
import { buildProfileInitials } from "@/features/profile/schemas/profile.schema";
import {
  RoomRepositoryError,
  type RoomRawDetailSnapshot,
  type RoomRepository,
} from "@/features/rooms/repositories/room-repository";
import {
  createInvitationInputSchema,
  createRoomInputSchema,
  joinRoomInputSchema,
  revokeInvitationInputSchema,
  roomIdActionSchema,
  unlockRoomInputSchema,
  updateRoomReviewStatusSchema,
  type RoomInvitationRow,
  type RoomParticipantDetailRow,
} from "@/features/rooms/schemas/room.schema";
import { describeRoomEvent } from "@/features/rooms/services/room-events";
import {
  isRoomMutableStatus,
  type CreatedRoomInvitation,
  type JoinRoomFlowResult,
  type RoomDetailData,
  type RoomEventEntry,
  type RoomInvitationStatus,
  type RoomInvitationSummary,
  type RoomParticipantSummary,
} from "@/features/rooms/types/room-domain";
import type { ActionResult } from "@/types/common";

export interface AuthenticatedRoomContext {
  internalUserId: string;
}

export interface RoomServiceDeps {
  getContext: () => Promise<AuthenticatedRoomContext | null>;
  repo: RoomRepository;
}

function formatZodIssue(error: ZodError): string {
  return error.issues[0]?.message ?? "Los datos enviados no son válidos.";
}

function computeInvitationStatus(
  row: RoomInvitationRow,
  nowMs: number = Date.now(),
): RoomInvitationStatus {
  if (row.revoked_at !== null) {
    return "revoked";
  }
  if (row.expires_at !== null && new Date(row.expires_at).getTime() <= nowMs) {
    return "expired";
  }
  if (row.max_uses !== null && row.uses_count >= row.max_uses) {
    return "exhausted";
  }
  return "active";
}

export function mapRoomInvitationRow(
  row: RoomInvitationRow,
  nowMs: number = Date.now(),
): RoomInvitationSummary {
  return {
    id: row.id,
    roomId: row.room_id,
    createdByParticipantId: row.created_by_participant_id,
    maxUses: row.max_uses,
    usesCount: row.uses_count,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    status: computeInvitationStatus(row, nowMs),
  };
}

export function mapRoomParticipantRow(
  row: RoomParticipantDetailRow,
  internalUserId: string,
): RoomParticipantSummary {
  return {
    id: row.id,
    roomId: row.room_id,
    participantKind: row.participant_kind,
    userId: row.user_id,
    guestIdentityId: row.guest_identity_id,
    role: row.role,
    status: row.status,
    displayName: row.display_name,
    shortName: row.short_name,
    initials: buildProfileInitials(row.short_name || row.display_name),
    colorToken: row.color_token,
    avatarUrl: row.avatar_url,
    ticketParticipationScope: row.ticket_participation_scope,
    confirmationStatus: row.confirmation_status,
    confirmedAt: row.confirmed_at,
    confirmationInvalidatedAt: row.confirmation_invalidated_at ?? null,
    leftHandlingStrategy: row.left_handling_strategy,
    joinedAt: row.joined_at,
    leftAt: row.left_at,
    isCurrentUser: row.participant_kind === "registered" && row.user_id === internalUserId,
  };
}

export function buildRoomDetailFromSnapshot(
  snapshot: RoomRawDetailSnapshot,
  internalUserId: string,
): RoomDetailData | null {
  const participants = snapshot.participants.map((row) =>
    mapRoomParticipantRow(row, internalUserId),
  );
  const currentParticipant = participants.find(
    (participant) => participant.isCurrentUser && participant.status === "active",
  );

  if (!currentParticipant) {
    return null;
  }

  const hostParticipant =
    participants.find(
      (participant) => participant.role === "host" && participant.status === "active",
    ) ?? null;

  const participantById = new Map(participants.map((item) => [item.id, item]));
  const nowMs = Date.now();

  const invitations =
    currentParticipant.role === "host"
      ? snapshot.invitations.map((row) => mapRoomInvitationRow(row, nowMs))
      : [];

  const recentEvents: RoomEventEntry[] = snapshot.events.map((event) => {
    const actor = event.actor_participant_id
      ? participantById.get(event.actor_participant_id)
      : undefined;

    const actorName = actor
      ? actor.displayName
      : event.actor_type === "system"
        ? "Sistema"
        : "Participante";
    const actorShortName = actor
      ? actor.shortName
      : event.actor_type === "system"
        ? "Sistema"
        : "Comensal";

    return {
      id: event.id,
      roomId: event.room_id,
      actorParticipantId: event.actor_participant_id,
      actorType: event.actor_type,
      actorName,
      actorShortName,
      actorInitials: buildProfileInitials(actorShortName || actorName),
      actorColor: actor?.colorToken ?? "cobalt",
      actorAvatarUrl: actor?.avatarUrl ?? null,
      eventType: event.event_type,
      actionText: describeRoomEvent(event.event_type, event.payload),
      createdAt: event.created_at,
    };
  });

  return {
    room: {
      id: snapshot.room.id,
      hostUserId: snapshot.room.host_user_id,
      roomCode: snapshot.room.room_code,
      name: snapshot.room.name,
      description: snapshot.room.description,
      status: snapshot.room.status,
      currency: snapshot.room.currency,
      accessMode: snapshot.room.access_mode,
      registrationRequirement: snapshot.room.registration_requirement,
      isDiscoverable: snapshot.room.is_discoverable,
      createdAt: snapshot.room.created_at,
      updatedAt: snapshot.room.updated_at,
      lastActivityAt: snapshot.room.last_activity_at,
      lockedAt: snapshot.room.locked_at,
      finishedAt: snapshot.room.finished_at,
    },
    currentParticipant,
    hostParticipant,
    participants,
    invitations,
    recentEvents,
    pendingIdentityConflictsCount: snapshot.pendingIdentityConflictsCount,
  };
}

function mapJoinSqlError(error: unknown): string {
  const message = error instanceof RoomRepositoryError ? error.message.toLowerCase() : "";

  if (message.includes("removed")) {
    return "No puedes volver a entrar en esta sala porque fuiste expulsado por el anfitrión.";
  }
  if (message.includes("immutable")) {
    return "Esta sala está bloqueada o finalizada y ya no admite nuevas incorporaciones.";
  }
  if (message.includes("registered account")) {
    return "Esta sala exige acceder con una cuenta registrada.";
  }
  if (message.includes("invitation token")) {
    return "La invitación no es válida, ha caducado o ya alcanzó su límite de usos.";
  }
  if (message.includes("pin configuration")) {
    return "La configuración de acceso de esta sala no está disponible.";
  }
  if (message.includes("too many failed pin")) {
    return "Demasiados intentos de PIN fallidos. Inténtalo de nuevo dentro de 15 minutos.";
  }
  if (message.includes("room not found") || message.includes("authentication required")) {
    return "No encontramos ninguna sala disponible con los datos indicados.";
  }

  return "No se pudo completar la entrada en la sala. Verifica el código e inténtalo de nuevo.";
}

function mapRoomLifecycleSqlError(error: unknown, fallback: string): string {
  const message = error instanceof RoomRepositoryError ? error.message.toLowerCase() : "";

  if (message.includes("only room host")) {
    return "Solo el anfitrión actual de la sala puede realizar esta acción.";
  }
  if (message.includes("already finalized")) {
    return "Esta sala ya fue finalizada y sus balances definitivos son inmutables.";
  }
  if (message.includes("draft/processing tickets") || message.includes("ocr processing")) {
    return "Publica o elimina todos los tickets en borrador o procesamiento OCR antes de finalizar la sala.";
  }
  if (message.includes("pending identity conflicts")) {
    return "Resuelve los conflictos de identidad pendientes antes de finalizar la sala.";
  }
  if (message.includes("0 active eligible participants")) {
    return "Hay productos o conceptos sin participantes activos elegibles para repartir el sobrante.";
  }
  if (message.includes("no participants with positive consumption weight")) {
    return "Hay un concepto proporcional que no tiene ningún consumo asignado para poder repartirse.";
  }
  if (message.includes("cannot be locked")) {
    return "Solo pueden bloquearse salas que estén abiertas o pendientes de revisión.";
  }
  if (message.includes("only blocked rooms")) {
    return "Solo pueden reabrirse salas que estén bloqueadas.";
  }
  if (message.includes("immutable")) {
    return "La sala está bloqueada o finalizada y no permite modificaciones en este momento.";
  }

  return fallback;
}

export async function createRoomService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<{ roomId: string }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para crear una sala." };
  }

  const parsed = createRoomInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const roomId = await deps.repo.createRoom(parsed.data);
    return { ok: true, data: { roomId } };
  } catch (error) {
    const msg = error instanceof RoomRepositoryError ? error.message.toLowerCase() : "";
    if (msg.includes("pin secret")) {
      return { ok: false, error: "El acceso por código exige un PIN de al menos 4 caracteres." };
    }
    return {
      ok: false,
      error: "No pudimos crear la sala en Supabase. Revisa los datos e inténtalo de nuevo.",
    };
  }
}

export async function joinRoomService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<JoinRoomFlowResult>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para entrar en una sala." };
  }

  const parsed = joinRoomInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  const input = parsed.data;

  try {
    let targetRoomId: string | null = input.roomId;

    if (!targetRoomId) {
      const resolution = await deps.repo.resolveRoomEntry({
        roomCode: input.roomCode,
        invitationToken: input.invitationToken,
      });

      if (!resolution.resolved) {
        switch (resolution.reason) {
          case "invitation_revoked":
            return { ok: false, error: "Esta invitación fue revocada por el anfitrión." };
          case "invitation_expired":
            return { ok: false, error: "Esta invitación ha caducado." };
          case "invitation_exhausted":
            return { ok: false, error: "Esta invitación ya alcanzó el límite de usos." };
          default:
            return {
              ok: false,
              error:
                input.invitationToken !== null
                  ? "La invitación no es válida o ya no está disponible."
                  : "No encontramos ninguna sala disponible con ese código.",
            };
        }
      }

      if (resolution.already_member) {
        return {
          ok: true,
          data: { status: "joined", roomId: resolution.room_id, alreadyMember: true },
        };
      }

      if (resolution.is_immutable) {
        return {
          ok: false,
          error: "Esta sala está bloqueada o finalizada y no admite nuevos participantes.",
        };
      }

      if (resolution.requires_pin && !input.pinSecret) {
        // Never leak `room_id` to the browser before PIN verification succeeds.
        return { ok: true, data: { status: "pin_required" } };
      }

      targetRoomId = resolution.room_id;
    }

    const attempt = await deps.repo.attemptJoinRoom({
      roomId: targetRoomId,
      pinSecret: input.pinSecret,
      invitationToken: input.invitationToken,
      ticketScope: input.ticketScope,
    });

    if (!attempt.ok) {
      if (attempt.error === "pin_locked") {
        return {
          ok: true,
          data: { status: "pin_locked", lockedUntil: attempt.locked_until ?? null },
        };
      }

      return {
        ok: true,
        data: { status: "pin_invalid", failedAttempts: attempt.failed_attempts },
      };
    }

    return {
      ok: true,
      data: { status: "joined", roomId: targetRoomId, alreadyMember: false },
    };
  } catch (error) {
    return { ok: false, error: mapJoinSqlError(error) };
  }
}

export async function getRoomDetailService(
  roomId: string,
  deps: RoomServiceDeps,
): Promise<ActionResult<RoomDetailData | null>> {
  const parsedId = roomIdActionSchema.safeParse({ roomId });
  if (!parsedId.success) {
    return { ok: true, data: null };
  }

  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para ver esta sala." };
  }

  try {
    const snapshot = await deps.repo.getRoomDetailSnapshot(
      parsedId.data.roomId,
      ctx.internalUserId,
    );
    if (!snapshot) {
      return { ok: true, data: null };
    }

    return {
      ok: true,
      data: buildRoomDetailFromSnapshot(snapshot, ctx.internalUserId),
    };
  } catch {
    return {
      ok: false,
      error: "No pudimos cargar el detalle de la sala desde Supabase.",
    };
  }
}

export async function createRoomInvitationService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<CreatedRoomInvitation>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = createInvitationInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const snapshot = await deps.repo.getRoomDetailSnapshot(parsed.data.roomId, ctx.internalUserId);
    const detail = snapshot ? buildRoomDetailFromSnapshot(snapshot, ctx.internalUserId) : null;

    if (!detail || detail.currentParticipant.role !== "host") {
      return { ok: false, error: "Solo el anfitrión actual puede crear invitaciones." };
    }

    if (!isRoomMutableStatus(detail.room.status)) {
      return {
        ok: false,
        error: "No se pueden crear invitaciones en una sala bloqueada o finalizada.",
      };
    }

    const plaintextToken = crypto.randomBytes(32).toString("base64url");
    const tokenHash = crypto.createHash("sha256").update(plaintextToken).digest("hex");
    const expiresAt =
      parsed.data.expiresInHours !== null
        ? new Date(Date.now() + parsed.data.expiresInHours * 3600_000).toISOString()
        : null;

    const row = await deps.repo.createInvitation({
      roomId: parsed.data.roomId,
      createdByParticipantId: detail.currentParticipant.id,
      tokenHash,
      maxUses: parsed.data.maxUses,
      expiresAt,
    });

    return {
      ok: true,
      data: {
        invitation: mapRoomInvitationRow(row),
        plaintextToken,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: mapRoomLifecycleSqlError(error, "No se pudo generar la invitación."),
    };
  }
}

export async function revokeRoomInvitationService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<{ revoked: true }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = revokeInvitationInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const snapshot = await deps.repo.getRoomDetailSnapshot(parsed.data.roomId, ctx.internalUserId);
    const detail = snapshot ? buildRoomDetailFromSnapshot(snapshot, ctx.internalUserId) : null;

    if (!detail || detail.currentParticipant.role !== "host") {
      return { ok: false, error: "Solo el anfitrión actual puede revocar invitaciones." };
    }

    if (!isRoomMutableStatus(detail.room.status)) {
      return {
        ok: false,
        error: "No se pueden revocar invitaciones cuando la sala está bloqueada o finalizada.",
      };
    }

    const revoked = await deps.repo.revokeInvitation(parsed.data.roomId, parsed.data.invitationId);
    if (!revoked) {
      return { ok: false, error: "La invitación ya estaba revocada o no existe." };
    }

    return { ok: true, data: { revoked: true } };
  } catch (error) {
    return {
      ok: false,
      error: mapRoomLifecycleSqlError(error, "No se pudo revocar la invitación."),
    };
  }
}

export async function lockRoomService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<{ status: "bloqueada" }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = roomIdActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    await deps.repo.lockRoom(parsed.data.roomId);
    return { ok: true, data: { status: "bloqueada" } };
  } catch (error) {
    return {
      ok: false,
      error: mapRoomLifecycleSqlError(error, "No se pudo bloquear la sala."),
    };
  }
}

export async function unlockRoomService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<{ status: "abierta" | "pendiente_revision" }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = unlockRoomInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    await deps.repo.unlockRoom(parsed.data.roomId, parsed.data.targetStatus);
    return { ok: true, data: { status: parsed.data.targetStatus } };
  } catch (error) {
    return {
      ok: false,
      error: mapRoomLifecycleSqlError(error, "No se pudo desbloquear la sala."),
    };
  }
}

export async function updateRoomReviewStatusService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<{ status: "abierta" | "pendiente_revision" }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = updateRoomReviewStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const snapshot = await deps.repo.getRoomDetailSnapshot(parsed.data.roomId, ctx.internalUserId);
    const detail = snapshot ? buildRoomDetailFromSnapshot(snapshot, ctx.internalUserId) : null;

    if (!detail || detail.currentParticipant.role !== "host") {
      return { ok: false, error: "Solo el anfitrión actual puede cambiar el estado de la sala." };
    }

    if (!isRoomMutableStatus(detail.room.status)) {
      return {
        ok: false,
        error: "No se puede cambiar el estado operativo de una sala bloqueada o finalizada.",
      };
    }

    await deps.repo.updateRoomReviewStatus(parsed.data.roomId, parsed.data.targetStatus);
    return { ok: true, data: { status: parsed.data.targetStatus } };
  } catch (error) {
    return {
      ok: false,
      error: mapRoomLifecycleSqlError(error, "No se pudo actualizar el estado de la sala."),
    };
  }
}

export async function finalizeRoomService(
  rawInput: unknown,
  deps: RoomServiceDeps,
): Promise<ActionResult<{ snapshotId: string }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = roomIdActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const snapshot = await deps.repo.getRoomDetailSnapshot(parsed.data.roomId, ctx.internalUserId);
    const detail = snapshot ? buildRoomDetailFromSnapshot(snapshot, ctx.internalUserId) : null;

    if (!detail || detail.currentParticipant.role !== "host") {
      return { ok: false, error: "Solo el anfitrión actual puede finalizar la sala." };
    }

    if (detail.room.status === "finalizada") {
      return {
        ok: false,
        error: "Esta sala ya ha sido finalizada y no puede cerrarse dos veces.",
      };
    }

    if (detail.pendingIdentityConflictsCount > 0) {
      return {
        ok: false,
        error: "Resuelve los conflictos de identidad pendientes antes de finalizar la sala.",
      };
    }

    const snapshotId = await deps.repo.finalizeRoom(parsed.data.roomId);
    return { ok: true, data: { snapshotId } };
  } catch (error) {
    return {
      ok: false,
      error: mapRoomLifecycleSqlError(error, "No se pudo finalizar la sala."),
    };
  }
}
