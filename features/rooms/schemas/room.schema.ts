import { z } from "zod";
import { PARTICIPANT_COLOR_TOKENS } from "@/features/profile/schemas/profile.schema";

export const roomStatusEnumSchema = z.enum([
  "abierta",
  "pendiente_revision",
  "bloqueada",
  "finalizada",
]);

export const roomAccessModeEnumSchema = z.enum(["abierta", "por_codigo", "solo_invitacion"]);

export const roomRegistrationRequirementEnumSchema = z.enum(["opcional", "obligatorio"]);

export const ticketParticipationScopeEnumSchema = z.enum([
  "all_existing_and_future",
  "future_only",
]);

export const ROOM_CODE_REGEX = /^[A-Z0-9-]{6,16}$/;

export const createRoomInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "El nombre de la sala debe tener al menos 2 caracteres.")
      .max(100, "El nombre de la sala no puede superar los 100 caracteres."),
    description: z
      .string()
      .trim()
      .max(500, "La descripción no puede superar los 500 caracteres.")
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Selecciona una divisa ISO 4217 válida (3 letras)."),
    accessMode: roomAccessModeEnumSchema,
    registrationRequirement: roomRegistrationRequirementEnumSchema,
    isDiscoverable: z.boolean(),
    pinSecret: z
      .string()
      .trim()
      .max(32, "El PIN no puede superar los 32 caracteres.")
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.accessMode === "por_codigo") {
      if (!data.pinSecret || data.pinSecret.length < 4) {
        ctx.addIssue({
          code: "custom",
          path: ["pinSecret"],
          message: "El acceso por código exige un PIN de al menos 4 caracteres.",
        });
      }
    } else if (data.pinSecret !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["pinSecret"],
        message: "Solo las salas con acceso por código utilizan PIN.",
      });
    }

    if (data.accessMode === "solo_invitacion" && data.isDiscoverable) {
      ctx.addIssue({
        code: "custom",
        path: ["isDiscoverable"],
        message: "Una sala de solo invitación no puede ser descubrible por código.",
      });
    }
  });

export type CreateRoomInput = z.infer<typeof createRoomInputSchema>;

export const joinRoomInputSchema = z
  .object({
    roomCode: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    invitationToken: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    roomId: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    pinSecret: z
      .string()
      .trim()
      .max(32, "El PIN no puede superar los 32 caracteres.")
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    ticketScope: ticketParticipationScopeEnumSchema.default("all_existing_and_future"),
  })
  .strict()
  .superRefine((data, ctx) => {
    const provided = [data.roomCode, data.invitationToken, data.roomId].filter(Boolean);
    if (provided.length !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["roomCode"],
        message: "Indica un código de sala o un enlace de invitación válido.",
      });
      return;
    }

    if (data.roomCode && !ROOM_CODE_REGEX.test(data.roomCode)) {
      ctx.addIssue({
        code: "custom",
        path: ["roomCode"],
        message: "El código debe tener entre 6 y 16 caracteres (letras, números o guiones).",
      });
    }

    if (
      data.invitationToken &&
      (data.invitationToken.length < 16 || data.invitationToken.length > 256)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["invitationToken"],
        message: "El token de invitación no tiene un formato válido.",
      });
    }

    if (data.roomId && !z.string().uuid().safeParse(data.roomId).success) {
      ctx.addIssue({
        code: "custom",
        path: ["roomId"],
        message: "El identificador de sala del enlace no es válido.",
      });
    }
  });

export type JoinRoomInput = z.infer<typeof joinRoomInputSchema>;

export const createInvitationInputSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    maxUses: z
      .number()
      .int("El límite de usos debe ser entero.")
      .min(1, "El límite mínimo es 1 uso.")
      .max(1000, "El límite máximo es 1000 usos.")
      .nullable(),
    expiresInHours: z
      .number()
      .int("La expiración debe expresarse en horas enteras.")
      .min(1, "La expiración mínima es de 1 hora.")
      .max(720, "La expiración máxima es de 30 días (720 horas).")
      .nullable(),
  })
  .strict();

export type CreateInvitationInput = z.infer<typeof createInvitationInputSchema>;

export const revokeInvitationInputSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    invitationId: z.string().uuid("Identificador de invitación no válido."),
  })
  .strict();

export const roomIdActionSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
  })
  .strict();

export const unlockRoomInputSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    targetStatus: z.enum(["abierta", "pendiente_revision"]),
  })
  .strict();

export const updateRoomReviewStatusSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    targetStatus: z.enum(["abierta", "pendiente_revision"]),
  })
  .strict();

export const roomDetailRowSchema = z.object({
  id: z.string().uuid(),
  host_user_id: z.string().uuid(),
  room_code: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  status: roomStatusEnumSchema,
  currency: z.string().length(3),
  access_mode: roomAccessModeEnumSchema,
  registration_requirement: roomRegistrationRequirementEnumSchema,
  is_discoverable: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  last_activity_at: z.string(),
  locked_at: z.string().nullable(),
  finished_at: z.string().nullable(),
});

export const roomParticipantDetailRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  participant_kind: z.enum(["registered", "guest", "managed"]),
  user_id: z.string().uuid().nullable(),
  guest_identity_id: z.string().uuid().nullable(),
  role: z.enum(["host", "participant"]),
  status: z.enum(["active", "left", "removed"]),
  display_name: z.string().min(1),
  short_name: z.string().min(1),
  color_token: z.enum(PARTICIPANT_COLOR_TOKENS),
  avatar_url: z.string().nullable(),
  ticket_participation_scope: ticketParticipationScopeEnumSchema,
  confirmation_status: z.enum(["pending", "confirmed"]),
  confirmed_at: z.string().nullable(),
  confirmation_invalidated_at: z.string().nullable().optional().default(null),
  left_handling_strategy: z
    .enum(["keep_consumptions", "release_consumptions", "redistribute_remaining"])
    .nullable(),
  joined_at: z.string(),
  left_at: z.string().nullable(),
});

export const roomInvitationRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  created_by_participant_id: z.string().uuid(),
  max_uses: z.number().int().positive().nullable(),
  uses_count: z.number().int().nonnegative(),
  expires_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
  created_at: z.string(),
});

export const roomEventDetailRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  actor_participant_id: z.string().uuid().nullable(),
  actor_type: z.enum(["user", "guest", "system"]),
  event_type: z.string().min(1),
  entity_type: z.string().min(1),
  entity_id: z.string().uuid().nullable(),
  payload: z.record(z.string(), z.unknown()).nullable(),
  created_at: z.string(),
});

export const resolveRoomEntryRpcResponseSchema = z.discriminatedUnion("resolved", [
  z.object({
    resolved: z.literal(true),
    room_id: z.string().uuid(),
    access_mode: roomAccessModeEnumSchema,
    registration_requirement: roomRegistrationRequirementEnumSchema,
    requires_pin: z.boolean(),
    already_member: z.boolean(),
    is_immutable: z.boolean(),
  }),
  z.object({
    resolved: z.literal(false),
    reason: z.enum([
      "not_available",
      "invitation_revoked",
      "invitation_expired",
      "invitation_exhausted",
    ]),
  }),
]);

export const attemptJoinRoomRpcResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    participant_id: z.string().uuid(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum(["invalid_pin", "pin_locked"]),
    failed_attempts: z.number().int().nonnegative().optional(),
    locked_until: z.string().nullable().optional(),
  }),
]);

export const publicResolveRoomEntryInputSchema = z
  .object({
    roomCode: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    invitationToken: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .strict()
  .superRefine((data, ctx) => {
    const provided = [data.roomCode, data.invitationToken].filter(Boolean);
    if (provided.length !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["roomCode"],
        message: "Indica un código de sala o un enlace de invitación válido.",
      });
      return;
    }

    if (data.roomCode && !ROOM_CODE_REGEX.test(data.roomCode)) {
      ctx.addIssue({
        code: "custom",
        path: ["roomCode"],
        message: "El código debe tener entre 6 y 16 caracteres (letras, números o guiones).",
      });
    }

    if (
      data.invitationToken &&
      (data.invitationToken.length < 16 || data.invitationToken.length > 256)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["invitationToken"],
        message: "El token de invitación no tiene un formato válido.",
      });
    }
  });

export const publicResolveRoomEntryRpcResponseSchema = z.discriminatedUnion("resolved", [
  z.object({
    resolved: z.literal(true),
    access_mode: roomAccessModeEnumSchema,
    registration_requirement: roomRegistrationRequirementEnumSchema,
    requires_pin: z.boolean(),
    is_immutable: z.boolean(),
  }),
  z.object({
    resolved: z.literal(false),
    reason: z.enum([
      "not_available",
      "invitation_revoked",
      "invitation_expired",
      "invitation_exhausted",
    ]),
  }),
]);

export const joinRoomAsGuestInputSchema = z
  .object({
    roomCode: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    invitationToken: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    pinSecret: z
      .string()
      .trim()
      .max(32, "El PIN no puede superar los 32 caracteres.")
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    displayName: z
      .string()
      .trim()
      .min(1, "Introduce tu nombre para participar como invitado.")
      .max(80, "El nombre no puede superar los 80 caracteres."),
    shortName: z
      .string()
      .trim()
      .min(1, "Introduce un alias corto.")
      .max(24, "El alias corto no puede superar los 24 caracteres.")
      .optional(),
    avatarColor: z.enum(PARTICIPANT_COLOR_TOKENS).default("teal"),
    ticketScope: ticketParticipationScopeEnumSchema.default("all_existing_and_future"),
    turnstileToken: z
      .string()
      .trim()
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .strict()
  .superRefine((data, ctx) => {
    const provided = [data.roomCode, data.invitationToken].filter(Boolean);
    if (provided.length !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["roomCode"],
        message: "Indica un código de sala o una invitación válida.",
      });
    }
  });

export const joinRoomAsGuestRpcResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    room_id: z.string().uuid(),
    guest_identity_id: z.string().uuid(),
    participant_id: z.string().uuid(),
    already_member: z.boolean(),
    reused_session: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum([
      "not_available",
      "invitation_revoked",
      "invitation_expired",
      "invitation_exhausted",
      "invalid_pin",
      "pin_locked",
    ]),
    failed_attempts: z.number().int().nonnegative().optional(),
    locked_until: z.string().nullable().optional(),
  }),
]);

export const guestRoomDetailRpcSchema = z.object({
  guest_identity_id: z.string().uuid(),
  room: roomDetailRowSchema,
  participants: z.array(roomParticipantDetailRowSchema),
  events: z.array(roomEventDetailRowSchema),
});

export type RoomDetailRow = z.infer<typeof roomDetailRowSchema>;
export type RoomParticipantDetailRow = z.infer<typeof roomParticipantDetailRowSchema>;
export type RoomInvitationRow = z.infer<typeof roomInvitationRowSchema>;
export type RoomEventDetailRow = z.infer<typeof roomEventDetailRowSchema>;
export type ResolveRoomEntryRpcResponse = z.infer<typeof resolveRoomEntryRpcResponseSchema>;
export type AttemptJoinRoomRpcResponse = z.infer<typeof attemptJoinRoomRpcResponseSchema>;
export type PublicResolveRoomEntryRpcResponse = z.infer<
  typeof publicResolveRoomEntryRpcResponseSchema
>;
export type JoinRoomAsGuestRpcResponse = z.infer<typeof joinRoomAsGuestRpcResponseSchema>;
export type GuestRoomDetailRpcPayload = z.infer<typeof guestRoomDetailRpcSchema>;
