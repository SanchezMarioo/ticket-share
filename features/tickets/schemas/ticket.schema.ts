import { z } from "zod";
import {
  nonNegativeCentsSchema,
  positiveQuantitySchema,
  SCALE_TEN_THOUSANDTHS,
} from "@/features/products/schemas/product.schema";

export const ticketStatusEnumSchema = z.enum([
  "draft",
  "ocr_processing",
  "active",
  "ready",
  "locked",
]);

export const ocrStatusEnumSchema = z.enum(["none", "pending", "completed", "failed"]);

export const ticketItemDraftSchema = z
  .object({
    id: z.string().uuid().optional().nullable(),
    name: z
      .string()
      .trim()
      .min(1, "Cada producto debe tener nombre.")
      .max(160, "El nombre del producto no puede superar los 160 caracteres."),
    note: z
      .string()
      .trim()
      .max(300, "La nota no puede superar los 300 caracteres.")
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null)),
    unitPriceCents: nonNegativeCentsSchema,
    quantity: positiveQuantitySchema,
    unitOfMeasure: z
      .string()
      .trim()
      .min(1, "La unidad de medida es obligatoria.")
      .max(24, "La unidad no puede superar los 24 caracteres.")
      .default("unit"),
    grossTotalCents: nonNegativeCentsSchema.optional().nullable(),
    lineDiscountCents: nonNegativeCentsSchema.default(0),
    totalPriceCents: nonNegativeCentsSchema,
    promoLabel: z
      .string()
      .trim()
      .max(60, "La etiqueta de oferta no puede superar los 60 caracteres.")
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (
      item.grossTotalCents !== undefined &&
      item.grossTotalCents !== null &&
      item.totalPriceCents !== item.grossTotalCents - item.lineDiscountCents
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["totalPriceCents"],
        message: "El importe neto de línea debe coincidir con bruto menos descuento.",
      });
    }
  });

export const ticketConceptDraftSchema = z
  .object({
    conceptType: z.enum(["tax", "discount", "tip", "other"]),
    label: z
      .string()
      .trim()
      .min(1, "Cada concepto debe tener etiqueta.")
      .max(120, "La etiqueta no puede superar los 120 caracteres."),
    inputMode: z.enum(["fixed_amount", "percentage"]).default("fixed_amount"),
    percentageValue: z
      .number()
      .finite()
      .min(0, "El porcentaje no puede ser negativo.")
      .max(100, "El porcentaje no puede superar el 100 %.")
      .refine((value) => {
        const scaled = Number((value * SCALE_TEN_THOUSANDTHS).toFixed(6));
        return Number.isInteger(scaled) && scaled >= 0;
      }, "El porcentaje admite como máximo 4 decimales de precisión.")
      .optional()
      .nullable(),
    amountCents: nonNegativeCentsSchema,
    distributionMethod: z.enum(["proportional", "equal", "manual"]).default("proportional"),
    manualAllocations: z
      .array(
        z.object({
          participantId: z.string().uuid(),
          amountCents: nonNegativeCentsSchema,
        }),
      )
      .optional(),
  })
  .strict()
  .superRefine((concept, ctx) => {
    if (
      concept.inputMode === "percentage" &&
      (concept.percentageValue === undefined || concept.percentageValue === null)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["percentageValue"],
        message: "Los conceptos porcentuales requieren indicar el porcentaje.",
      });
    }
    if (concept.distributionMethod === "manual") {
      if (concept.inputMode === "percentage") {
        ctx.addIssue({
          code: "custom",
          path: ["distributionMethod"],
          message: "El reparto manual requiere un importe fijo.",
        });
      }
      const allocs = concept.manualAllocations ?? [];
      const sum = allocs.reduce((acc, item) => acc + item.amountCents, 0);
      if (sum !== concept.amountCents) {
        ctx.addIssue({
          code: "custom",
          path: ["manualAllocations"],
          message: "La suma de asignaciones manuales debe coincidir con el importe del concepto.",
        });
      }
    }
  });

export const createTicketInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    title: z
      .string()
      .trim()
      .min(1, "Introduce un nombre para el ticket.")
      .max(120, "El nombre del ticket no puede superar los 120 caracteres."),
    merchantName: z
      .string()
      .trim()
      .max(120, "El comercio no puede superar los 120 caracteres.")
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null)),
    declaredTotalCents: nonNegativeCentsSchema.optional().nullable(),
    pricesIncludeVat: z.boolean().default(true),
    status: z.enum(["draft", "active"]).default("draft"),
    items: z.array(ticketItemDraftSchema).max(250).default([]),
    concepts: z.array(ticketConceptDraftSchema).max(30).default([]),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === "active" && data.items.length < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: "Un ticket publicado necesita al menos un producto.",
      });
    }
    if (
      data.pricesIncludeVat &&
      data.concepts.some(
        (concept) => concept.conceptType === "tax" && concept.inputMode === "percentage",
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["concepts"],
        message: "No se puede añadir IVA porcentual si los precios ya incluyen IVA.",
      });
    }
  });

export const saveTicketReviewInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    ticketId: z.string().uuid("Ticket no válido."),
    title: z
      .string()
      .trim()
      .min(1, "El nombre del ticket es obligatorio.")
      .max(120, "El nombre del ticket no puede superar los 120 caracteres."),
    merchantName: z
      .string()
      .trim()
      .max(120, "El comercio no puede superar los 120 caracteres.")
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null)),
    declaredTotalCents: nonNegativeCentsSchema.optional().nullable(),
    pricesIncludeVat: z.boolean().optional().nullable(),
    items: z.array(ticketItemDraftSchema).max(250),
    concepts: z.array(ticketConceptDraftSchema).max(30).optional().nullable(),
    publish: z.boolean().default(false),
    forceDeleteConsumptions: z.boolean().default(false),
    changeSummary: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((value) => (value && value.length > 0 ? value : "Revisión y edición del ticket")),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.pricesIncludeVat === true &&
      data.concepts?.some(
        (concept) => concept.conceptType === "tax" && concept.inputMode === "percentage",
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["concepts"],
        message: "No se puede aplicar un IVA porcentual adicional cuando los precios incluyen IVA.",
      });
    }
  });

export const setTicketStatusInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    ticketId: z.string().uuid("Ticket no válido."),
    targetStatus: z.enum(["active", "ready", "locked"]),
  })
  .strict();

export const deleteTicketInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    ticketId: z.string().uuid("Ticket no válido."),
    confirmWithConsumptions: z.boolean().default(false),
  })
  .strict();

export const runTicketOcrInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    ticketId: z.string().uuid("Ticket no válido."),
    replaceDraftItems: z.boolean().default(true),
  })
  .strict();

export const nonNegativeConsumptionQuantitySchema = z
  .number()
  .finite("La cantidad debe ser un número válido.")
  .min(0, "La cantidad no puede ser negativa.")
  .refine((value) => {
    const scaled = Number((value * SCALE_TEN_THOUSANDTHS).toFixed(6));
    return Number.isInteger(scaled) && scaled >= 0;
  }, "La cantidad admite como máximo 4 decimales de precisión.");

export const upsertItemConsumptionInputSchema = z
  .object({
    roomId: z.string().uuid("Sala no válida."),
    ticketItemId: z.string().uuid("Producto no válido."),
    participantId: z.string().uuid("Participante no válido.").optional(),
    quantity: nonNegativeConsumptionQuantitySchema,
  })
  .strict();

export const saveTicketReviewRpcResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    status: ticketStatusEnumSchema,
    deleted_consumptions_count: z.number().int().nonnegative(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum(["consumptions_exist", "below_assigned_consumptions"]),
    consumptions_count: z.number().int().nonnegative().optional(),
    item_name: z.string().optional(),
    assigned_quantity: z.union([z.number(), z.string()]).optional(),
    requested_quantity: z.union([z.number(), z.string()]).optional(),
  }),
]);

export const deleteTicketRpcResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    released_consumptions_count: z.number().int().nonnegative(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.literal("consumptions_exist"),
    consumptions_count: z.number().int().nonnegative(),
  }),
]);

export const guestTicketConsumptionRpcRowSchema = z.object({
  id: z.string().uuid(),
  ticket_item_id: z.string().uuid(),
  participant_id: z.string().uuid(),
  quantity: z.union([z.number(), z.string()]),
  assignment_source: z.enum(["self_assigned", "host_assigned"]),
  allocation_status: z.enum(["active", "frozen"]),
  updated_at: z.string(),
});

export const guestTicketItemRpcRowSchema = z.object({
  id: z.string().uuid(),
  ticket_id: z.string().uuid(),
  name: z.string(),
  note: z.string().nullable(),
  unit_price_cents: z.number().int().nonnegative(),
  quantity: z.union([z.number(), z.string()]),
  unit_of_measure: z.string(),
  gross_total_cents: z.number().int().nonnegative().nullable(),
  line_discount_cents: z.number().int().nonnegative(),
  total_price_cents: z.number().int().nonnegative(),
  promo_label: z.string().nullable(),
  display_order: z.number().int().nonnegative(),
  consumptions: z.array(guestTicketConsumptionRpcRowSchema),
});

export const guestTicketRpcRowSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  created_by_participant_id: z.string().uuid(),
  title: z.string(),
  merchant_name: z.string().nullable(),
  status: ticketStatusEnumSchema,
  photo_storage_path: z.string().nullable(),
  photo_mime_type: z.string().nullable(),
  photo_size_bytes: z.number().int().nullable(),
  photo_expires_at: z.string().nullable(),
  ocr_status: ocrStatusEnumSchema,
  prices_include_vat: z.boolean().default(true),
  items_subtotal_cents: z.number().int().nonnegative(),
  declared_total_cents: z.number().int().nonnegative().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  items: z.array(guestTicketItemRpcRowSchema),
  eligible_participant_ids: z.array(z.string().uuid()),
  concepts: z.array(
    z.object({
      id: z.string().uuid(),
      concept_type: z.enum(["tax", "discount", "tip", "other"]),
      label: z.string(),
      input_mode: z.enum(["fixed_amount", "percentage"]),
      percentage_value: z.union([z.number(), z.string()]).nullable(),
      amount_cents: z.number().int().nonnegative(),
      distribution_method: z.enum(["proportional", "equal", "manual"]),
      manual_allocations: z
        .array(
          z.object({
            participant_id: z.string().uuid(),
            amount_cents: z.number().int().nonnegative(),
          }),
        )
        .default([]),
    }),
  ),
});

export const guestTicketRpcListSchema = z.array(guestTicketRpcRowSchema);

export type TicketItemDraftInput = z.infer<typeof ticketItemDraftSchema>;
export type TicketConceptDraftInput = z.infer<typeof ticketConceptDraftSchema>;
export type CreateTicketInput = z.infer<typeof createTicketInputSchema>;
export type SaveTicketReviewInput = z.infer<typeof saveTicketReviewInputSchema>;
export type GuestTicketRpcRow = z.infer<typeof guestTicketRpcRowSchema>;
