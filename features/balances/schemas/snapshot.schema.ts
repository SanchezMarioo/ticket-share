import { z } from "zod";
import { PARTICIPANT_COLOR_TOKENS } from "@/features/profile/schemas/profile.schema";

const nonNegCents = z.number().int().nonnegative();

const snapshotTicketSchema = z.object({
  ticket_id: z.string().uuid(),
  title: z.string().min(1),
  merchant_name: z.string().nullable().optional().default(null),
  status: z.string().min(1),
  prices_include_vat: z.boolean().default(true),
  declared_total_cents: nonNegCents.nullable().optional().default(null),
  items_subtotal_cents: nonNegCents.default(0),
});

const snapshotAllocationEntrySchema = z.object({
  participant_id: z.string().uuid(),
  amount_cents: nonNegCents,
});

const snapshotConceptSchema = z.object({
  concept_id: z.string().uuid(),
  ticket_id: z.string().uuid().nullable().optional().default(null),
  label: z.string().min(1),
  concept_type: z.enum(["tax", "discount", "tip", "other"]),
  input_mode: z.enum(["fixed_amount", "percentage"]),
  percentage_value: z.number().nullable().optional().default(null),
  amount_cents: nonNegCents,
  distribution_method: z.enum(["proportional", "equal", "manual"]),
  is_vat: z.boolean().optional().default(false),
  allocations: z.array(snapshotAllocationEntrySchema).default([]),
});

const snapshotManualExpenseSchema = z.object({
  expense_id: z.string().uuid(),
  ticket_id: z.string().uuid().nullable().optional().default(null),
  concept: z.string().min(1),
  amount_cents: nonNegCents,
  allocations: z.array(snapshotAllocationEntrySchema).default([]),
});

export const roomSnapshotDetailsSchema = z
  .object({
    tickets: z.array(snapshotTicketSchema).default([]),
    concepts: z.array(snapshotConceptSchema).default([]),
    manual_expenses: z.array(snapshotManualExpenseSchema).default([]),
  })
  .nullable()
  .optional()
  .default(null);

export const roomBalanceSnapshotRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  finalized_by_participant_id: z.string().uuid(),
  currency: z.string().length(3),
  room_grand_total_cents: nonNegCents,
  items_total_cents: nonNegCents,
  manual_expenses_total_cents: nonNegCents,
  taxes_total_cents: nonNegCents,
  tips_total_cents: nonNegCents,
  others_total_cents: nonNegCents,
  discounts_total_cents: nonNegCents,
  snapshot_version: z.number().int().positive(),
  snapshot_details: roomSnapshotDetailsSchema,
  created_at: z.string(),
});

const participantItemLineSchema = z.object({
  item_id: z.string().uuid(),
  ticket_id: z.string().uuid(),
  ticket_title: z.string().min(1),
  item_name: z.string().min(1),
  item_quantity: z.number().nonnegative(),
  item_total_price_cents: nonNegCents,
  explicit_quantity: z.number().nonnegative().default(0),
  explicit_cents: nonNegCents.default(0),
  leftover_cents: nonNegCents.default(0),
  total_cents: nonNegCents.default(0),
});

const participantConceptLineSchema = z.object({
  concept_id: z.string().uuid(),
  ticket_id: z.string().uuid().nullable().optional().default(null),
  label: z.string().min(1),
  concept_type: z.enum(["tax", "discount", "tip", "other"]),
  distribution_method: z.enum(["proportional", "equal", "manual"]),
  is_vat: z.boolean().optional().default(false),
  amount_cents: nonNegCents,
});

const participantManualLineSchema = z.object({
  expense_id: z.string().uuid(),
  ticket_id: z.string().uuid().nullable().optional().default(null),
  concept: z.string().min(1),
  amount_cents: nonNegCents,
});

export const participantBreakdownPayloadSchema = z.object({
  explicit: nonNegCents.optional().default(0),
  leftover: nonNegCents.optional().default(0),
  manual: nonNegCents.optional().default(0),
  taxes: nonNegCents.optional().default(0),
  tips: nonNegCents.optional().default(0),
  others: nonNegCents.optional().default(0),
  discounts: nonNegCents.optional().default(0),
  adj: z.number().int().optional().default(0),
  items: z.array(participantItemLineSchema).optional().default([]),
  concepts: z.array(participantConceptLineSchema).optional().default([]),
  manual_expenses: z.array(participantManualLineSchema).optional().default([]),
});

export const participantBalanceSnapshotRowSchema = z.object({
  id: z.string().uuid(),
  snapshot_id: z.string().uuid(),
  room_id: z.string().uuid(),
  participant_id: z.string().uuid(),
  participant_name_snapshot: z.string().min(1),
  participant_color_snapshot: z.enum(PARTICIPANT_COLOR_TOKENS),
  explicit_items_cents: nonNegCents,
  leftover_items_cents: nonNegCents,
  manual_expenses_cents: nonNegCents,
  taxes_cents: nonNegCents,
  tips_cents: nonNegCents,
  others_cents: nonNegCents,
  discounts_cents: nonNegCents,
  cent_adjustment_cents: z.number().int(),
  total_due_cents: nonNegCents,
  breakdown_payload: participantBreakdownPayloadSchema,
  created_at: z.string(),
});

export const guestParticipantBalanceSnapshotRowSchema = participantBalanceSnapshotRowSchema.extend({
  participant_kind: z.enum(["registered", "guest", "managed"]),
  participant_role: z.enum(["host", "participant"]),
  participant_status: z.enum(["active", "left", "removed"]),
});

export const guestRoomBalanceSnapshotRpcSchema = z.object({
  snapshot: roomBalanceSnapshotRowSchema,
  participant_snapshots: z.array(guestParticipantBalanceSnapshotRowSchema),
});

export type RoomBalanceSnapshotRow = z.infer<typeof roomBalanceSnapshotRowSchema>;
export type ParticipantBalanceSnapshotRow = z.infer<typeof participantBalanceSnapshotRowSchema>;
export type GuestRoomBalanceSnapshotRpcPayload = z.infer<typeof guestRoomBalanceSnapshotRpcSchema>;
