import { z } from "zod";
import { itemConsumptionEntrySchema } from "@/features/consumptions/schemas/consumption.schema";
import {
  nonNegativeCentsSchema,
  positiveCentsSchema,
  productLineItemSchema,
} from "@/features/products/schemas/product.schema";

export const currencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "La divisa debe ser un código ISO 4217 de 3 letras mayúsculas (ej. EUR).");

export const conceptTypeSchema = z.enum(["tax", "discount", "tip", "other"]);

export const conceptInputModeSchema = z.enum(["fixed_amount", "percentage"]);

export const conceptDistributionMethodSchema = z.enum(["proportional", "equal", "manual"]);

export const equalDistributionScopeSchema = z
  .enum(["all_eligible_active", "positive_net_consumption_only"])
  .default("all_eligible_active");

export const globalConceptPercentageOrderSchema = z
  .enum(["discount_then_tip", "independent_items_subtotal"])
  .default("discount_then_tip");

export const financialPolicyConfigSchema = z
  .object({
    equalDistributionScope: equalDistributionScopeSchema,
    globalConceptPercentageOrder: globalConceptPercentageOrderSchema,
  })
  .default({
    equalDistributionScope: "all_eligible_active",
    globalConceptPercentageOrder: "discount_then_tip",
  });

export const percentageValueSchema = z
  .number()
  .finite()
  .min(0, "El porcentaje no puede ser negativo.")
  .max(100, "El porcentaje no puede superar 100.")
  .refine((value) => {
    const scaled = Number((value * 10_000).toFixed(6));
    return Number.isInteger(scaled);
  }, "El porcentaje admite como máximo 4 decimales.");

export const participantAllocationSchema = z.object({
  participantId: z.string().trim().min(1),
  amountCents: nonNegativeCentsSchema,
});

export const additionalConceptSchema = z
  .object({
    id: z.string().trim().min(1),
    roomId: z.string().trim().min(1),
    ticketId: z.string().trim().min(1).nullable(),
    conceptType: conceptTypeSchema,
    label: z.string().trim().min(1).max(120),
    inputMode: conceptInputModeSchema,
    percentageValue: percentageValueSchema.nullish(),
    amountCents: nonNegativeCentsSchema.nullish(),
    distributionMethod: conceptDistributionMethodSchema,
    manualAllocations: z.array(participantAllocationSchema).optional(),
  })
  .superRefine((concept, ctx) => {
    if (concept.inputMode === "percentage") {
      if (concept.percentageValue === undefined || concept.percentageValue === null) {
        ctx.addIssue({
          code: "custom",
          path: ["percentageValue"],
          message: "percentageValue es obligatorio cuando inputMode = 'percentage'.",
        });
      }
      if (concept.distributionMethod === "manual") {
        ctx.addIssue({
          code: "custom",
          path: ["distributionMethod"],
          message:
            "Los conceptos porcentuales recalculables no pueden combinarse con asignaciones manuales fijas sin importe fijo explícito.",
        });
      }
    } else if (concept.amountCents === undefined || concept.amountCents === null) {
      ctx.addIssue({
        code: "custom",
        path: ["amountCents"],
        message: "amountCents es obligatorio cuando inputMode = 'fixed_amount'.",
      });
    }

    if (concept.distributionMethod === "manual") {
      const allocations = concept.manualAllocations ?? [];
      if (allocations.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["manualAllocations"],
          message: "manualAllocations es obligatorio cuando distributionMethod = 'manual'.",
        });
      }
      const seen = new Set<string>();
      for (const row of allocations) {
        if (seen.has(row.participantId)) {
          ctx.addIssue({
            code: "custom",
            path: ["manualAllocations"],
            message: `Asignación manual duplicada para el participante "${row.participantId}".`,
          });
        }
        seen.add(row.participantId);
      }
      if (concept.amountCents !== undefined && concept.amountCents !== null) {
        const sum = allocations.reduce((acc, row) => acc + row.amountCents, 0);
        if (sum !== concept.amountCents) {
          ctx.addIssue({
            code: "custom",
            path: ["manualAllocations"],
            message:
              "La suma de manualAllocations debe coincidir exactamente con amountCents del concepto.",
          });
        }
      }
    }
  });

export const manualExpenseSchema = z
  .object({
    id: z.string().trim().min(1),
    roomId: z.string().trim().min(1),
    ticketId: z.string().trim().min(1).nullable(),
    concept: z.string().trim().min(1).max(160),
    amountCents: positiveCentsSchema,
    allocations: z.array(participantAllocationSchema).min(1),
  })
  .superRefine((expense, ctx) => {
    const seen = new Set<string>();
    let sum = 0;
    for (const row of expense.allocations) {
      if (seen.has(row.participantId)) {
        ctx.addIssue({
          code: "custom",
          path: ["allocations"],
          message: `Asignación duplicada para el participante "${row.participantId}".`,
        });
      }
      seen.add(row.participantId);
      sum += row.amountCents;
    }

    if (sum !== expense.amountCents) {
      ctx.addIssue({
        code: "custom",
        path: ["allocations"],
        message:
          "La suma de allocations en un gasto manual debe igualar exactamente amountCents (Regla 10).",
      });
    }
  });

export const roomParticipantDomainSchema = z
  .object({
    id: z.string().trim().min(1),
    roomId: z.string().trim().min(1),
    kind: z.enum(["registered", "guest", "managed"]),
    userId: z.string().trim().min(1).nullish(),
    guestIdentityId: z.string().trim().min(1).nullish(),
    role: z.enum(["host", "participant"]),
    status: z.enum(["active", "left", "removed"]),
    displayName: z.string().trim().min(1).max(80),
    shortName: z.string().trim().min(1).max(24),
    colorToken: z.enum(["teal", "cobalt", "ochre", "plum", "rose", "cyan", "olive", "indigo"]),
    ticketParticipationScope: z.enum(["all_existing_and_future", "future_only"]),
    confirmationStatus: z.enum(["pending", "confirmed"]),
    leftHandlingStrategy: z
      .enum(["keep_consumptions", "release_consumptions", "redistribute_remaining"])
      .nullish(),
  })
  .superRefine((p, ctx) => {
    const validIdentity =
      (p.kind === "registered" && Boolean(p.userId) && !p.guestIdentityId) ||
      (p.kind === "guest" && !p.userId && Boolean(p.guestIdentityId) && p.role === "participant") ||
      (p.kind === "managed" && !p.userId && !p.guestIdentityId && p.role === "participant");

    if (!validIdentity) {
      ctx.addIssue({
        code: "custom",
        message:
          "Invariante de identidad inválido: solo 'registered' puede ser 'host', y 'managed' no admite credenciales.",
      });
    }
  });

export const ticketCalculationInputSchema = z.object({
  ticket: z.object({
    id: z.string().trim().min(1),
    roomId: z.string().trim().min(1),
    title: z.string().trim().min(1).max(120),
    merchantName: z.string().trim().max(120).nullish(),
    status: z.enum(["draft", "ocr_processing", "active", "ready", "locked"]),
    ocrStatus: z.enum(["none", "pending", "completed", "failed"]),
    declaredTotalCents: nonNegativeCentsSchema.nullish(),
  }),
  eligibleParticipants: z.array(
    z.object({
      ticketId: z.string().trim().min(1),
      participantId: z.string().trim().min(1),
      isEligible: z.boolean(),
      inclusionReason: z.enum(["initial_scope", "future_ticket_auto", "host_override"]),
    }),
  ),
  products: z.array(productLineItemSchema),
  consumptions: z.array(itemConsumptionEntrySchema),
});

export const roomBalanceCalculationInputSchema = z
  .object({
    roomId: z.string().trim().min(1),
    currency: currencyCodeSchema,
    participants: z.array(roomParticipantDomainSchema),
    tickets: z.array(ticketCalculationInputSchema),
    manualExpenses: z.array(manualExpenseSchema),
    additionalConcepts: z.array(additionalConceptSchema),
    policy: financialPolicyConfigSchema,
  })
  .superRefine((room, ctx) => {
    const participantIds = new Set<string>();
    for (const p of room.participants) {
      if (participantIds.has(p.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Participante duplicado en la sala: "${p.id}".`,
        });
      }
      participantIds.add(p.id);
      if (p.roomId !== room.roomId) {
        ctx.addIssue({
          code: "custom",
          message: `El participante "${p.id}" pertenece a otra sala ("${p.roomId}").`,
        });
      }
    }

    const ticketIds = new Set<string>();
    const productIds = new Set<string>();
    for (const t of room.tickets) {
      if (ticketIds.has(t.ticket.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Ticket duplicado en la sala: "${t.ticket.id}".`,
        });
      }
      ticketIds.add(t.ticket.id);
      if (t.ticket.roomId !== room.roomId) {
        ctx.addIssue({
          code: "custom",
          message: `El ticket "${t.ticket.id}" pertenece a otra sala ("${t.ticket.roomId}").`,
        });
      }
      for (const product of t.products) {
        if (productIds.has(product.id)) {
          ctx.addIssue({
            code: "custom",
            message: `Producto duplicado en la sala: "${product.id}".`,
          });
        }
        productIds.add(product.id);
      }
    }

    const expenseIds = new Set<string>();
    for (const expense of room.manualExpenses) {
      if (expenseIds.has(expense.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Gasto manual duplicado: "${expense.id}".`,
        });
      }
      expenseIds.add(expense.id);
      if (expense.roomId !== room.roomId) {
        ctx.addIssue({
          code: "custom",
          message: `El gasto manual "${expense.id}" pertenece a otra sala.`,
        });
      }
      if (expense.ticketId !== null && !ticketIds.has(expense.ticketId)) {
        ctx.addIssue({
          code: "custom",
          message: `El gasto manual "${expense.id}" referencia un ticket inexistente en la sala.`,
        });
      }
      for (const alloc of expense.allocations) {
        if (!participantIds.has(alloc.participantId)) {
          ctx.addIssue({
            code: "custom",
            message: `El gasto manual "${expense.id}" asigna importe a un participante ajeno a la sala.`,
          });
        }
      }
    }

    const conceptIds = new Set<string>();
    for (const concept of room.additionalConcepts) {
      if (conceptIds.has(concept.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Concepto adicional duplicado: "${concept.id}".`,
        });
      }
      conceptIds.add(concept.id);
      if (concept.roomId !== room.roomId) {
        ctx.addIssue({
          code: "custom",
          message: `El concepto adicional "${concept.id}" pertenece a otra sala.`,
        });
      }
      if (concept.ticketId !== null && !ticketIds.has(concept.ticketId)) {
        ctx.addIssue({
          code: "custom",
          message: `El concepto "${concept.id}" referencia un ticket inexistente en la sala.`,
        });
      }
      for (const alloc of concept.manualAllocations ?? []) {
        if (!participantIds.has(alloc.participantId)) {
          ctx.addIssue({
            code: "custom",
            message: `El concepto "${concept.id}" asigna importe manual a un participante ajeno a la sala.`,
          });
        }
      }
    }
  });
