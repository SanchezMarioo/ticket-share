import { z } from "zod";
import { PARTICIPANT_COLOR_TOKENS } from "@/features/profile/schemas/profile.schema";

const nonNegativeCentsSchema = z
  .union([z.number(), z.string()])
  .transform((value) => Number(value))
  .refine((value) => Number.isSafeInteger(value) && value >= 0, {
    message: "Importe en céntimos no válido.",
  });

export const roomStatusSchema = z.enum([
  "abierta",
  "pendiente_revision",
  "bloqueada",
  "finalizada",
]);

export const roomAccessModeSchema = z.enum(["abierta", "por_codigo", "solo_invitacion"]);

export const roomRegistrationRequirementSchema = z.enum(["opcional", "obligatorio"]);

export const participantKindSchema = z.enum(["registered", "guest", "managed"]);

export const participantRoleSchema = z.enum(["host", "participant"]);

export const participantStatusSchema = z.enum(["active", "left", "removed"]);

export const confirmationStatusSchema = z.enum(["pending", "confirmed"]);

export const dashboardUserRowSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string().min(1),
  short_name: z.string().min(1),
  avatar_url: z.string().nullable(),
  default_color: z.enum(PARTICIPANT_COLOR_TOKENS),
});

export const dashboardStatisticsRowSchema = z.object({
  rooms_hosted_count: z.number().int().nonnegative(),
  rooms_participated_count: z.number().int().nonnegative(),
  rooms_finalized_count: z.number().int().nonnegative(),
  tickets_shared_count: z.number().int().nonnegative(),
});

export const dashboardCurrencyStatisticsRowSchema = z.object({
  currency: z
    .string()
    .length(3)
    .regex(/^[A-Z]{3}$/),
  finalized_rooms_count: z.number().int().nonnegative(),
  cumulative_consumed_cents: nonNegativeCentsSchema,
});

export const dashboardRoomRowSchema = z.object({
  id: z.string().uuid(),
  host_user_id: z.string().uuid(),
  room_code: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  status: roomStatusSchema,
  currency: z
    .string()
    .length(3)
    .regex(/^[A-Z]{3}$/),
  access_mode: roomAccessModeSchema,
  registration_requirement: roomRegistrationRequirementSchema,
  created_at: z.string(),
  updated_at: z.string(),
  last_activity_at: z.string(),
  locked_at: z.string().nullable(),
  finished_at: z.string().nullable(),
});

export const dashboardRoomParticipantRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  participant_kind: participantKindSchema,
  user_id: z.string().uuid().nullable(),
  role: participantRoleSchema,
  status: participantStatusSchema,
  display_name: z.string().min(1),
  short_name: z.string().min(1),
  color_token: z.enum(PARTICIPANT_COLOR_TOKENS),
  avatar_url: z.string().nullable(),
  confirmation_status: confirmationStatusSchema,
  joined_at: z.string(),
});

export const dashboardRoomBalanceSnapshotRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  currency: z
    .string()
    .length(3)
    .regex(/^[A-Z]{3}$/),
  room_grand_total_cents: nonNegativeCentsSchema,
  created_at: z.string(),
});

export const dashboardParticipantBalanceSnapshotRowSchema = z.object({
  room_id: z.string().uuid(),
  participant_id: z.string().uuid(),
  total_due_cents: nonNegativeCentsSchema,
});

export const dashboardRoomEventRowSchema = z.object({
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

export type DashboardUserRow = z.infer<typeof dashboardUserRowSchema>;
export type DashboardStatisticsRow = z.infer<typeof dashboardStatisticsRowSchema>;
export type DashboardCurrencyStatisticsRow = z.infer<typeof dashboardCurrencyStatisticsRowSchema>;
export type DashboardRoomRow = z.infer<typeof dashboardRoomRowSchema>;
export type DashboardRoomParticipantRow = z.infer<typeof dashboardRoomParticipantRowSchema>;
export type DashboardRoomBalanceSnapshotRow = z.infer<typeof dashboardRoomBalanceSnapshotRowSchema>;
export type DashboardParticipantBalanceSnapshotRow = z.infer<
  typeof dashboardParticipantBalanceSnapshotRowSchema
>;
export type DashboardRoomEventRow = z.infer<typeof dashboardRoomEventRowSchema>;
