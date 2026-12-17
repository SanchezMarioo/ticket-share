import { ZodError } from "zod";
import type {
  ParticipantRepository,
  RoomParticipantContextRow,
} from "@/features/participants/repositories/participant-repository";
import {
  addManagedParticipantSchema,
  removeOrLeaveParticipantSchema,
  transferRoomHostSchema,
  updateManagedConfirmationSchema,
  updateManagedParticipantSchema,
  updateOwnConfirmationSchema,
} from "@/features/participants/schemas/participant.schema";
import {
  evaluateHostTransfer,
  type RoomParticipantEntity,
} from "@/features/participants/types/participant-policy";
import { mapRoomParticipantRow } from "@/features/rooms/services/room-service";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import {
  isRoomMutableStatus,
  type RoomParticipantSummary,
} from "@/features/rooms/types/room-domain";
import type { ActionResult } from "@/types/common";

export interface AuthenticatedParticipantContext {
  internalUserId: string;
}

export interface ParticipantServiceDeps {
  getContext: () => Promise<AuthenticatedParticipantContext | null>;
  repo: ParticipantRepository;
}

function formatZodIssue(error: ZodError): string {
  return error.issues[0]?.message ?? "Los datos del participante no son válidos.";
}

function toPolicyEntity(row: RoomParticipantSummary): RoomParticipantEntity {
  return {
    id: row.id,
    roomId: row.roomId,
    kind: row.participantKind,
    userId: row.userId,
    guestIdentityId: row.guestIdentityId,
    role: row.role,
    status: row.status,
    displayName: row.displayName,
    shortName: row.shortName,
    colorToken: row.colorToken,
    ticketParticipationScope: row.ticketParticipationScope,
    confirmationStatus: row.confirmationStatus,
    leftHandlingStrategy: row.leftHandlingStrategy,
  };
}

function findCurrentMember(
  context: RoomParticipantContextRow | null,
  internalUserId: string,
): {
  participants: RoomParticipantSummary[];
  current: RoomParticipantSummary;
} | null {
  if (!context) return null;
  const participants = context.participants.map((row) =>
    mapRoomParticipantRow(row, internalUserId),
  );
  const current = participants.find(
    (participant) => participant.isCurrentUser && participant.status === "active",
  );
  if (!current) return null;
  return { participants, current };
}

function mapParticipantSqlError(error: unknown, fallback: string): string {
  const message =
    error instanceof RoomRepositoryError || error instanceof Error
      ? error.message.toLowerCase()
      : "";

  if (message.includes("active host cannot leave or be removed")) {
    return "El anfitrión actual no puede salir sin transferir antes el rol a otro participante registrado.";
  }
  if (message.includes("only host can remove") || message.includes("only current room host")) {
    return "Solo el anfitrión actual de la sala puede realizar esta operación.";
  }
  if (message.includes("target must be an active registered")) {
    return "Solo puedes transferir el anfitrionazgo a un participante activo con cuenta registrada.";
  }
  if (message.includes("cannot transfer host on finalized room")) {
    return "No se puede transferir el rol de anfitrión en una sala finalizada.";
  }
  if (message.includes("already inactive")) {
    return "Este participante ya no está activo en la sala.";
  }
  if (message.includes("immutable")) {
    return "La sala está bloqueada o finalizada y no permite modificar participantes.";
  }

  return fallback;
}

export async function addManagedParticipantService(
  rawInput: unknown,
  deps: ParticipantServiceDeps,
): Promise<ActionResult<RoomParticipantSummary>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para añadir participantes." };
  }

  const parsed = addManagedParticipantSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const context = await deps.repo.getRoomParticipantsContext(parsed.data.roomId);
    const resolved = findCurrentMember(context, ctx.internalUserId);
    if (!context || !resolved || resolved.current.role !== "host") {
      return { ok: false, error: "Solo el anfitrión actual puede añadir participantes." };
    }

    if (!isRoomMutableStatus(context.roomStatus)) {
      return {
        ok: false,
        error: "No se pueden añadir participantes cuando la sala está bloqueada o finalizada.",
      };
    }

    const row = await deps.repo.insertManagedParticipant(parsed.data);
    return { ok: true, data: mapRoomParticipantRow(row, ctx.internalUserId) };
  } catch (error) {
    return {
      ok: false,
      error: mapParticipantSqlError(error, "No se pudo añadir el participante administrado."),
    };
  }
}

export async function updateManagedParticipantService(
  rawInput: unknown,
  deps: ParticipantServiceDeps,
): Promise<ActionResult<RoomParticipantSummary>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = updateManagedParticipantSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const context = await deps.repo.getRoomParticipantsContext(parsed.data.roomId);
    const resolved = findCurrentMember(context, ctx.internalUserId);
    if (!context || !resolved || resolved.current.role !== "host") {
      return { ok: false, error: "Solo el anfitrión puede editar participantes administrados." };
    }

    if (!isRoomMutableStatus(context.roomStatus)) {
      return {
        ok: false,
        error: "No se pueden editar participantes cuando la sala está bloqueada o finalizada.",
      };
    }

    const target = resolved.participants.find((item) => item.id === parsed.data.participantId);
    if (!target || target.participantKind !== "managed" || target.status !== "active") {
      return {
        ok: false,
        error: "Solo pueden editarse participantes administrados activos de esta sala.",
      };
    }

    const updated = await deps.repo.updateManagedParticipant(parsed.data);
    if (!updated) {
      return { ok: false, error: "No se encontró el participante administrado." };
    }

    return { ok: true, data: mapRoomParticipantRow(updated, ctx.internalUserId) };
  } catch (error) {
    return {
      ok: false,
      error: mapParticipantSqlError(error, "No se pudieron actualizar los datos del participante."),
    };
  }
}

export async function updateOwnConfirmationService(
  rawInput: unknown,
  deps: ParticipantServiceDeps,
): Promise<ActionResult<{ confirmationStatus: "pending" | "confirmed" }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = updateOwnConfirmationSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const context = await deps.repo.getRoomParticipantsContext(parsed.data.roomId);
    const resolved = findCurrentMember(context, ctx.internalUserId);
    if (!context || !resolved) {
      return { ok: false, error: "No perteneces a esta sala." };
    }

    if (!isRoomMutableStatus(context.roomStatus)) {
      return {
        ok: false,
        error: "La sala está bloqueada o finalizada y no permite cambiar confirmaciones.",
      };
    }

    const updated = await deps.repo.updateOwnConfirmation({
      roomId: parsed.data.roomId,
      participantId: resolved.current.id,
      confirmationStatus: parsed.data.confirmationStatus,
    });

    if (!updated) {
      return { ok: false, error: "No se pudo actualizar tu estado de confirmación." };
    }

    return {
      ok: true,
      data: { confirmationStatus: parsed.data.confirmationStatus },
    };
  } catch (error) {
    return {
      ok: false,
      error: mapParticipantSqlError(error, "No se pudo actualizar tu confirmación."),
    };
  }
}

export async function updateManagedConfirmationService(
  rawInput: unknown,
  deps: ParticipantServiceDeps,
): Promise<ActionResult<{ participantId: string; confirmationStatus: "pending" | "confirmed" }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = updateManagedConfirmationSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const context = await deps.repo.getRoomParticipantsContext(parsed.data.roomId);
    const resolved = findCurrentMember(context, ctx.internalUserId);
    if (!context || !resolved || resolved.current.role !== "host") {
      return {
        ok: false,
        error: "Solo el anfitrión actual puede actualizar la confirmación de administrados.",
      };
    }

    if (!isRoomMutableStatus(context.roomStatus)) {
      return {
        ok: false,
        error: "La sala está bloqueada o finalizada y no permite cambiar confirmaciones.",
      };
    }

    const target = resolved.participants.find((item) => item.id === parsed.data.participantId);
    if (!target || target.participantKind !== "managed" || target.status !== "active") {
      return {
        ok: false,
        error: "Solo pueden confirmarse participantes administrados activos de esta sala.",
      };
    }

    const updated = await deps.repo.updateManagedConfirmation({
      roomId: parsed.data.roomId,
      participantId: parsed.data.participantId,
      confirmationStatus: parsed.data.confirmationStatus,
    });

    if (!updated) {
      return {
        ok: false,
        error: "No se pudo actualizar la confirmación del participante administrado.",
      };
    }

    return {
      ok: true,
      data: {
        participantId: parsed.data.participantId,
        confirmationStatus: parsed.data.confirmationStatus,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: mapParticipantSqlError(
        error,
        "No se pudo actualizar la confirmación del participante administrado.",
      ),
    };
  }
}

export async function removeOrLeaveParticipantService(
  rawInput: unknown,
  deps: ParticipantServiceDeps,
): Promise<ActionResult<{ targetStatus: "left" | "removed"; selfLeft: boolean }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para realizar esta operación." };
  }

  const parsed = removeOrLeaveParticipantSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const context = await deps.repo.getRoomParticipantsContext(parsed.data.roomId);
    const resolved = findCurrentMember(context, ctx.internalUserId);
    if (!context || !resolved) {
      return { ok: false, error: "No tienes acceso a esta sala." };
    }

    if (!isRoomMutableStatus(context.roomStatus)) {
      return {
        ok: false,
        error: "No se permiten salidas ni expulsiones cuando la sala está bloqueada o finalizada.",
      };
    }

    const target = resolved.participants.find((item) => item.id === parsed.data.participantId);
    if (!target || target.status !== "active") {
      return { ok: false, error: "El participante indicado no está activo en la sala." };
    }

    if (target.role === "host") {
      return {
        ok: false,
        error:
          "El anfitrión actual no puede salir sin transferir antes el rol a otro participante registrado.",
      };
    }

    const isSelf = target.id === resolved.current.id;
    if (parsed.data.targetStatus === "removed" && resolved.current.role !== "host") {
      return { ok: false, error: "Solo el anfitrión actual puede expulsar participantes." };
    }

    if (parsed.data.targetStatus === "left" && !isSelf && resolved.current.role !== "host") {
      return { ok: false, error: "Solo puedes tramitar tu propia salida voluntaria." };
    }

    await deps.repo.removeOrLeaveParticipant(parsed.data);
    return {
      ok: true,
      data: {
        targetStatus: parsed.data.targetStatus,
        selfLeft: isSelf,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: mapParticipantSqlError(
        error,
        "No se pudo completar la operación sobre el participante.",
      ),
    };
  }
}

export async function transferRoomHostService(
  rawInput: unknown,
  deps: ParticipantServiceDeps,
): Promise<ActionResult<{ newHostParticipantId: string }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }

  const parsed = transferRoomHostSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const context = await deps.repo.getRoomParticipantsContext(parsed.data.roomId);
    const resolved = findCurrentMember(context, ctx.internalUserId);
    if (!context || !resolved) {
      return { ok: false, error: "No perteneces a esta sala." };
    }

    const target = resolved.participants.find(
      (item) => item.id === parsed.data.targetParticipantId,
    );
    if (!target) {
      return { ok: false, error: "No encontramos al participante destino en esta sala." };
    }

    const policyCheck = evaluateHostTransfer({
      roomStatus: context.roomStatus,
      currentHost: toPolicyEntity(resolved.current),
      targetParticipant: toPolicyEntity(target),
      policy: { mode: "registered_active_only" },
    });

    if (!policyCheck.allowed) {
      return {
        ok: false,
        error:
          policyCheck.reason ?? "No es posible transferir el anfitrionazgo a ese participante.",
      };
    }

    await deps.repo.transferRoomHost(parsed.data.roomId, parsed.data.targetParticipantId);
    return {
      ok: true,
      data: { newHostParticipantId: parsed.data.targetParticipantId },
    };
  } catch (error) {
    return {
      ok: false,
      error: mapParticipantSqlError(error, "No se pudo transferir el rol de anfitrión."),
    };
  }
}
