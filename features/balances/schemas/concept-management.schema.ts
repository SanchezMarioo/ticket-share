import { z } from "zod";
import {
  conceptDistributionMethodSchema,
  conceptInputModeSchema,
  conceptTypeSchema,
  percentageValueSchema,
} from "@/features/balances/schemas/balance.schema";
import { nonNegativeCentsSchema } from "@/features/products/schemas/product.schema";

export const conceptManualAllocationInputSchema = z
  .object({
    participantId: z.string().uuid("Participante no válido."),
    amountCents: nonNegativeCentsSchema,
  })
  .strict();

export const upsertAdditionalConceptInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    conceptId: z.string().uuid("Concepto no válido.").optional().nullable(),
    ticketId: z.string().uuid("Ticket no válido.").optional().nullable(),
    conceptType: conceptTypeSchema,
    label: z
      .string()
      .trim()
      .min(1, "Introduce un nombre para el concepto adicional.")
      .max(120, "El nombre no puede superar los 120 caracteres."),
    inputMode: conceptInputModeSchema,
    percentageValue: percentageValueSchema.optional().nullable(),
    amountCents: nonNegativeCentsSchema.optional().nullable(),
    distributionMethod: conceptDistributionMethodSchema,
    manualAllocations: z.array(conceptManualAllocationInputSchema).max(200).default([]),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.inputMode === "percentage") {
      if (data.percentageValue === undefined || data.percentageValue === null) {
        ctx.addIssue({
          code: "custom",
          path: ["percentageValue"],
          message: "Indica un porcentaje válido entre 0 % y 100 %.",
        });
      }
      if (data.distributionMethod === "manual") {
        ctx.addIssue({
          code: "custom",
          path: ["distributionMethod"],
          message:
            "El reparto manual solo admite importe fijo, para que los importes asignados sumen exactamente el total.",
        });
      }
      return;
    }

    if (data.amountCents === undefined || data.amountCents === null) {
      ctx.addIssue({
        code: "custom",
        path: ["amountCents"],
        message: "Indica un importe válido en céntimos no negativo.",
      });
      return;
    }

    if (data.distributionMethod === "manual") {
      if (data.amountCents > 0 && data.manualAllocations.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["manualAllocations"],
          message: "Asigna al menos a un participante cuando el reparto es manual.",
        });
      }

      const seen = new Set<string>();
      let sum = 0;
      for (const row of data.manualAllocations) {
        if (seen.has(row.participantId)) {
          ctx.addIssue({
            code: "custom",
            path: ["manualAllocations"],
            message: "No puedes repetir el mismo participante en el reparto manual.",
          });
        }
        if (row.amountCents > data.amountCents) {
          ctx.addIssue({
            code: "custom",
            path: ["manualAllocations"],
            message: "Ninguna asignación individual puede superar el importe total del concepto.",
          });
        }
        seen.add(row.participantId);
        sum += row.amountCents;
      }

      if (sum !== data.amountCents) {
        ctx.addIssue({
          code: "custom",
          path: ["manualAllocations"],
          message:
            "La suma de las asignaciones manuales debe coincidir exactamente con el importe del concepto.",
        });
      }
    }
  });

export const deleteAdditionalConceptInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    conceptId: z.string().uuid("Concepto no válido."),
  })
  .strict();

export const guestAdditionalConceptRpcRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  ticket_id: z.string().uuid().nullable(),
  concept_type: conceptTypeSchema,
  label: z.string(),
  input_mode: conceptInputModeSchema,
  percentage_value: z.union([z.number(), z.string()]).nullable(),
  amount_cents: z.number().int().nonnegative(),
  distribution_method: conceptDistributionMethodSchema,
  created_at: z.string(),
  updated_at: z.string(),
  manual_allocations: z
    .array(
      z.object({
        participant_id: z.string().uuid(),
        amount_cents: z.number().int().nonnegative(),
      }),
    )
    .default([]),
});

export const guestAdditionalConceptRpcListSchema = z.array(guestAdditionalConceptRpcRowSchema);

export type UpsertAdditionalConceptInput = z.infer<typeof upsertAdditionalConceptInputSchema>;
export type DeleteAdditionalConceptInput = z.infer<typeof deleteAdditionalConceptInputSchema>;
export type GuestAdditionalConceptRpcRow = z.infer<typeof guestAdditionalConceptRpcRowSchema>;
