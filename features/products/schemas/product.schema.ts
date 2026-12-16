import { z } from "zod";

export const SCALE_TEN_THOUSANDTHS = 10_000;

export const safeCentsSchema = z
  .number()
  .int("Los importes monetarios deben expresarse en céntimos enteros.")
  .refine(Number.isSafeInteger, "El importe excede el rango entero seguro de JavaScript.");

export const nonNegativeCentsSchema = safeCentsSchema.min(
  0,
  "El importe monetario no puede ser negativo.",
);

export const positiveCentsSchema = safeCentsSchema.positive(
  "El importe monetario debe ser mayor que cero.",
);

export const positiveQuantitySchema = z
  .number()
  .finite("La cantidad debe ser un número finito.")
  .positive("La cantidad debe ser mayor que cero.")
  .refine((value) => {
    const scaled = Number((value * SCALE_TEN_THOUSANDTHS).toFixed(6));
    return Number.isInteger(scaled) && scaled > 0;
  }, "La cantidad admite como máximo 4 decimales de precisión.");

export const productLineItemSchema = z
  .object({
    id: z.string().trim().min(1),
    ticketId: z.string().trim().min(1),
    name: z.string().trim().min(1).max(160),
    category: z.string().trim().max(80).nullish(),
    note: z.string().trim().max(300).nullish(),
    unitPriceCents: nonNegativeCentsSchema,
    quantity: positiveQuantitySchema,
    unitOfMeasure: z.string().trim().min(1).max(24).default("unit"),
    grossTotalCents: nonNegativeCentsSchema.nullish(),
    lineDiscountCents: nonNegativeCentsSchema.default(0),
    totalPriceCents: nonNegativeCentsSchema,
    promoLabel: z.string().trim().max(60).nullish(),
    displayOrder: z.number().int().min(0).default(0),
  })
  .superRefine((item, ctx) => {
    if (
      item.grossTotalCents !== undefined &&
      item.grossTotalCents !== null &&
      item.totalPriceCents !== item.grossTotalCents - item.lineDiscountCents
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["totalPriceCents"],
        message:
          "totalPriceCents debe coincidir exactamente con grossTotalCents - lineDiscountCents.",
      });
    }
  });

export type ProductLineItemInput = z.infer<typeof productLineItemSchema>;
