import { z } from "zod";
import { positiveQuantitySchema } from "@/features/products/schemas/product.schema";

export const consumptionSourceSchema = z.enum(["self_assigned", "host_assigned"]);

export const consumptionStatusSchema = z.enum(["active", "frozen"]);

export const leftHandlingStrategySchema = z.enum([
  "keep_consumptions",
  "release_consumptions",
  "redistribute_remaining",
]);

export const manualExpensesOnExitPolicySchema = z.enum([
  "preserve_manual_allocations",
  "require_manual_reassignment",
]);

export const participantExitPolicySchema = z.object({
  manualExpensesOnRelease: manualExpensesOnExitPolicySchema,
});

export const itemConsumptionEntrySchema = z.object({
  id: z.string().trim().min(1),
  ticketItemId: z.string().trim().min(1),
  ticketId: z.string().trim().min(1),
  participantId: z.string().trim().min(1),
  quantity: positiveQuantitySchema,
  source: consumptionSourceSchema,
  status: consumptionStatusSchema.default("active"),
});

export type ItemConsumptionEntryInput = z.infer<typeof itemConsumptionEntrySchema>;
