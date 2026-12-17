import { z } from "zod";
import { PARTICIPANT_COLOR_TOKENS } from "@/features/profile/schemas/profile.schema";
import { ticketParticipationScopeEnumSchema } from "@/features/rooms/schemas/room.schema";

export const leftHandlingStrategySchema = z.enum([
  "keep_consumptions",
  "release_consumptions",
  "redistribute_remaining",
]);

export const addManagedParticipantSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    displayName: z
      .string()
      .trim()
      .min(1, "El nombre del participante es obligatorio.")
      .max(80, "El nombre no puede superar los 80 caracteres."),
    shortName: z
      .string()
      .trim()
      .min(1, "El nombre corto es obligatorio.")
      .max(24, "El nombre corto no puede superar los 24 caracteres."),
    colorToken: z.enum(PARTICIPANT_COLOR_TOKENS),
    ticketParticipationScope: ticketParticipationScopeEnumSchema.default("all_existing_and_future"),
  })
  .strict();

export type AddManagedParticipantInput = z.infer<typeof addManagedParticipantSchema>;

export const updateManagedParticipantSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    participantId: z.string().uuid("Identificador de participante no válido."),
    displayName: z
      .string()
      .trim()
      .min(1, "El nombre del participante es obligatorio.")
      .max(80, "El nombre no puede superar los 80 caracteres."),
    shortName: z
      .string()
      .trim()
      .min(1, "El nombre corto es obligatorio.")
      .max(24, "El nombre corto no puede superar los 24 caracteres."),
    colorToken: z.enum(PARTICIPANT_COLOR_TOKENS),
  })
  .strict();

export type UpdateManagedParticipantInput = z.infer<typeof updateManagedParticipantSchema>;

export const removeOrLeaveParticipantSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    participantId: z.string().uuid("Identificador de participante no válido."),
    targetStatus: z.enum(["left", "removed"]),
    strategy: leftHandlingStrategySchema,
  })
  .strict();

export type RemoveOrLeaveParticipantInput = z.infer<typeof removeOrLeaveParticipantSchema>;

export const transferRoomHostSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    targetParticipantId: z.string().uuid("Identificador del participante destino no válido."),
  })
  .strict();

export type TransferRoomHostInput = z.infer<typeof transferRoomHostSchema>;

export const updateOwnConfirmationSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    confirmationStatus: z.enum(["pending", "confirmed"]),
  })
  .strict();

export type UpdateOwnConfirmationInput = z.infer<typeof updateOwnConfirmationSchema>;

export const updateManagedConfirmationSchema = z
  .object({
    roomId: z.string().uuid("Identificador de sala no válido."),
    participantId: z.string().uuid("Identificador de participante no válido."),
    confirmationStatus: z.enum(["pending", "confirmed"]),
  })
  .strict();

export type UpdateManagedConfirmationInput = z.infer<typeof updateManagedConfirmationSchema>;
