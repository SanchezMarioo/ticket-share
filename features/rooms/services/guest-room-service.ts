import { ZodError } from "zod";
import { buildProfileInitials } from "@/features/profile/schemas/profile.schema";
import type { GuestRoomRepository } from "@/features/rooms/repositories/guest-room-repository";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import {
  joinRoomAsGuestInputSchema,
  publicResolveRoomEntryInputSchema,
  type GuestRoomDetailRpcPayload,
} from "@/features/rooms/schemas/room.schema";
import { describeRoomEvent } from "@/features/rooms/services/room-events";
import type {
  GuestJoinFlowResult,
  PublicRoomEntryResolved,
  RoomDetailData,
  RoomEventEntry,
  RoomParticipantSummary,
} from "@/features/rooms/types/room-domain";
import type { TurnstileVerificationResult } from "@/lib/security/turnstile";
import type { ActionResult } from "@/types/common";

const GUEST_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function formatZodIssue(error: ZodError): string {
  return error.issues[0]?.message ?? "Los datos enviados no son válidos.";
}

function mapGuestSqlError(error: unknown): string {
  const message =
    error instanceof RoomRepositoryError
      ? error.message.toLowerCase()
      : error instanceof Error
        ? error.message.toLowerCase()
        : "";

  if (message.includes("supabase_service_role_key")) {
    return "Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor (.env.local) para gestionar sesiones de invitado.";
  }
  if (message.includes("requires a registered account")) {
    return "Esta sala exige acceder con una cuenta registrada.";
  }
  if (message.includes("removed")) {
    return "No puedes volver a entrar en esta sala porque fuiste expulsado por el anfitrión.";
  }
  if (message.includes("immutable")) {
    return "Esta sala está bloqueada o finalizada y no admite nuevas incorporaciones.";
  }
  if (message.includes("display name") || message.includes("short name")) {
    return "Introduce un nombre válido para identificarte en la sala.";
  }

  return "No se pudo completar tu acceso como invitado. Inténtalo de nuevo.";
}

export interface GuestJoinServiceResult {
  outcome: GuestJoinFlowResult;
  newSessionSecret: string | null;
  expiresAt: Date;
}

export interface GuestRoomServiceDeps {
  repo: Pick<GuestRoomRepository, "resolveRoomEntryPublic" | "joinRoomAsGuest">;
  verifyTurnstile: (token: string | null | undefined) => Promise<TurnstileVerificationResult>;
  generateSessionSecret: () => string;
  hashSessionSecret: (secret: string) => string;
  existingSessionTokenHash?: string | null;
  now?: () => number;
}

export async function resolvePublicRoomEntryService(
  rawInput: unknown,
  repo: Pick<GuestRoomRepository, "resolveRoomEntryPublic">,
): Promise<ActionResult<PublicRoomEntryResolved>> {
  const parsed = publicResolveRoomEntryInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const res = await repo.resolveRoomEntryPublic({
      roomCode: parsed.data.roomCode,
      invitationToken: parsed.data.invitationToken,
    });

    if (!res.resolved) {
      switch (res.reason) {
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
              parsed.data.invitationToken !== null
                ? "La invitación no es válida o ya no está disponible."
                : "No encontramos ninguna sala disponible con ese código.",
          };
      }
    }

    return {
      ok: true,
      data: {
        resolved: true,
        accessMode: res.access_mode,
        registrationRequirement: res.registration_requirement,
        requiresPin: res.requires_pin,
        isImmutable: res.is_immutable,
      },
    };
  } catch {
    return {
      ok: false,
      error: "No pudimos verificar el acceso a la sala en este momento.",
    };
  }
}

export async function joinRoomAsGuestService(
  rawInput: unknown,
  deps: GuestRoomServiceDeps,
): Promise<ActionResult<GuestJoinServiceResult>> {
  const parsed = joinRoomAsGuestInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  const input = parsed.data;
  const turnstileResult = await deps.verifyTurnstile(input.turnstileToken);
  if (!turnstileResult.ok) {
    return {
      ok: false,
      error: turnstileResult.error ?? "No se pudo verificar el CAPTCHA.",
    };
  }

  const nowMs = (deps.now ?? Date.now)();
  const expiresAt = new Date(nowMs + GUEST_SESSION_TTL_MS);
  const newSecret = deps.generateSessionSecret();
  const newSessionTokenHash = deps.hashSessionSecret(newSecret);
  const derivedShortName = (input.shortName ?? input.displayName.slice(0, 24)).trim();

  try {
    const attempt = await deps.repo.joinRoomAsGuest({
      roomCode: input.roomCode,
      invitationToken: input.invitationToken,
      pinSecret: input.pinSecret,
      displayName: input.displayName,
      shortName: derivedShortName,
      avatarColor: input.avatarColor,
      ticketScope: input.ticketScope,
      newSessionTokenHash,
      sessionExpiresAt: expiresAt.toISOString(),
      existingSessionTokenHash: deps.existingSessionTokenHash ?? null,
    });

    if (!attempt.ok) {
      if (attempt.error === "pin_locked") {
        return {
          ok: true,
          data: {
            outcome: { status: "pin_locked", lockedUntil: attempt.locked_until ?? null },
            newSessionSecret: null,
            expiresAt,
          },
        };
      }
      if (attempt.error === "invalid_pin") {
        return {
          ok: true,
          data: {
            outcome: { status: "pin_invalid", failedAttempts: attempt.failed_attempts },
            newSessionSecret: null,
            expiresAt,
          },
        };
      }
      if (attempt.error === "invitation_revoked") {
        return { ok: false, error: "Esta invitación fue revocada por el anfitrión." };
      }
      if (attempt.error === "invitation_expired") {
        return { ok: false, error: "Esta invitación ha caducado." };
      }
      if (attempt.error === "invitation_exhausted") {
        return { ok: false, error: "Esta invitación ya alcanzó el límite de usos." };
      }
      return {
        ok: false,
        error: "No encontramos ninguna sala disponible con los datos indicados.",
      };
    }

    return {
      ok: true,
      data: {
        outcome: {
          status: "joined",
          roomId: attempt.room_id,
          alreadyMember: attempt.already_member,
        },
        newSessionSecret: attempt.reused_session ? null : newSecret,
        expiresAt,
      },
    };
  } catch (error) {
    return { ok: false, error: mapGuestSqlError(error) };
  }
}

export function buildGuestRoomDetailFromPayload(
  payload: GuestRoomDetailRpcPayload,
): RoomDetailData | null {
  const participants: RoomParticipantSummary[] = payload.participants.map((row) => ({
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
    isCurrentUser:
      row.participant_kind === "guest" && row.guest_identity_id === payload.guest_identity_id,
  }));

  const currentParticipant = participants.find(
    (item) => item.isCurrentUser && item.status === "active",
  );
  if (!currentParticipant) {
    return null;
  }

  const hostParticipant =
    participants.find((item) => item.role === "host" && item.status === "active") ?? null;
  const participantById = new Map(participants.map((item) => [item.id, item]));

  const recentEvents: RoomEventEntry[] = payload.events.map((event) => {
    const actor = event.actor_participant_id
      ? participantById.get(event.actor_participant_id)
      : undefined;
    const actorName = actor
      ? actor.displayName
      : event.actor_type === "system"
        ? "Sistema"
        : "Participante";
    const actorShortName = actor ? actor.shortName : actorName;
    return {
      id: event.id,
      roomId: event.room_id,
      actorParticipantId: event.actor_participant_id,
      actorType: event.actor_type,
      actorName,
      actorShortName,
      actorInitials: buildProfileInitials(actorShortName),
      actorColor: actor?.colorToken ?? "indigo",
      actorAvatarUrl: actor?.avatarUrl ?? null,
      eventType: event.event_type,
      actionText: describeRoomEvent(event.event_type, event.payload),
      createdAt: event.created_at,
    };
  });

  return {
    room: {
      id: payload.room.id,
      hostUserId: payload.room.host_user_id,
      roomCode: payload.room.room_code,
      name: payload.room.name,
      description: payload.room.description,
      status: payload.room.status,
      currency: payload.room.currency,
      accessMode: payload.room.access_mode,
      registrationRequirement: payload.room.registration_requirement,
      isDiscoverable: payload.room.is_discoverable,
      createdAt: payload.room.created_at,
      updatedAt: payload.room.updated_at,
      lastActivityAt: payload.room.last_activity_at,
      lockedAt: payload.room.locked_at,
      finishedAt: payload.room.finished_at,
    },
    currentParticipant,
    hostParticipant,
    participants,
    invitations: [],
    recentEvents,
    pendingIdentityConflictsCount: 0,
  };
}
