import { FinancialDomainError } from "@/features/balances/services/amount-calculator";
import {
  distributeAdditionalConcept,
  type ConceptDistributionContext,
} from "@/features/balances/services/distribution-methods";
import type {
  AdditionalConceptInput,
  AllocatedConceptBreakdown,
  EqualDistributionScope,
  GlobalConceptPercentageOrder,
  ManualExpenseInput,
} from "@/features/balances/types/financial";
import type { Cents } from "@/features/products/types/product";

export interface ManualExpensesSummary {
  totalCents: Cents;
  perParticipantCents: Readonly<Record<string, Cents>>;
}

export interface ConceptsResolutionResult {
  breakdowns: readonly AllocatedConceptBreakdown[];
  taxesTotalCents: Cents;
  tipsTotalCents: Cents;
  othersTotalCents: Cents;
  discountsTotalCents: Cents;
  unallocatedTotalCents: Cents;
  perParticipantTaxesCents: Readonly<Record<string, Cents>>;
  perParticipantTipsCents: Readonly<Record<string, Cents>>;
  perParticipantOthersCents: Readonly<Record<string, Cents>>;
  perParticipantDiscountsCents: Readonly<Record<string, Cents>>;
  perParticipantSignedCentAdjustmentCents: Readonly<Record<string, Cents>>;
}

/**
 * Validates and aggregates individual manual expenses within a given scope (ticket or room-global).
 * Enforces Rule 10 (`sum(allocations) === expense.amountCents`).
 */
export function aggregateManualExpenses(
  expenses: readonly ManualExpenseInput[],
): ManualExpensesSummary {
  const perParticipant: Record<string, Cents> = {};
  let totalCents = 0;

  for (const expense of expenses) {
    if (!Number.isSafeInteger(expense.amountCents) || expense.amountCents <= 0) {
      throw new FinancialDomainError(
        "INVALID_MANUAL_EXPENSE_AMOUNT",
        `El gasto manual "${expense.concept}" debe tener un importe positivo en céntimos.`,
      );
    }

    const seen = new Set<string>();
    let allocatedSum = 0;

    for (const allocation of expense.allocations) {
      if (seen.has(allocation.participantId)) {
        throw new FinancialDomainError(
          "DUPLICATE_MANUAL_EXPENSE_PARTICIPANT",
          `El gasto manual "${expense.concept}" repite al participante "${allocation.participantId}".`,
        );
      }
      if (!Number.isSafeInteger(allocation.amountCents) || allocation.amountCents < 0) {
        throw new FinancialDomainError(
          "INVALID_MANUAL_EXPENSE_ALLOCATION",
          `Asignación inválida en gasto manual "${expense.concept}".`,
        );
      }
      seen.add(allocation.participantId);
      allocatedSum += allocation.amountCents;
      perParticipant[allocation.participantId] =
        (perParticipant[allocation.participantId] ?? 0) + allocation.amountCents;
    }

    if (allocatedSum !== expense.amountCents) {
      throw new FinancialDomainError(
        "MANUAL_EXPENSE_SUM_MISMATCH",
        `El gasto manual "${expense.concept}" suma ${allocatedSum} céntimos en asignaciones frente a ${expense.amountCents}.`,
      );
    }

    totalCents += expense.amountCents;
  }

  return {
    totalCents,
    perParticipantCents: perParticipant,
  };
}

/**
 * Resolves and distributes a group of additional concepts (`tax`, `discount`, `tip`, `other`),
 * applying discounts prior to percentage non-discount concepts when `percentageOrder === "discount_then_tip"`.
 */
export function resolveAdditionalConceptGroup(params: {
  concepts: readonly AdditionalConceptInput[];
  activeEligibleParticipantIds: readonly string[];
  participantItemSubtotalsCents: Readonly<Record<string, Cents>>;
  itemsSubtotalCents: Cents;
  equalDistributionScope: EqualDistributionScope;
  percentageOrder: GlobalConceptPercentageOrder;
}): ConceptsResolutionResult {
  const {
    concepts,
    activeEligibleParticipantIds,
    participantItemSubtotalsCents,
    itemsSubtotalCents,
    equalDistributionScope,
    percentageOrder,
  } = params;

  const discountConcepts = concepts.filter((c) => c.conceptType === "discount");
  const surchargeConcepts = concepts.filter((c) => c.conceptType !== "discount");

  const perParticipantTaxes: Record<string, Cents> = {};
  const perParticipantTips: Record<string, Cents> = {};
  const perParticipantOthers: Record<string, Cents> = {};
  const perParticipantDiscounts: Record<string, Cents> = {};
  const perParticipantSignedAdjustment: Record<string, Cents> = {};

  const breakdownsById = new Map<string, AllocatedConceptBreakdown>();

  let taxesTotalCents = 0;
  let tipsTotalCents = 0;
  let othersTotalCents = 0;
  let discountsTotalCents = 0;
  let unallocatedTotalCents = 0;

  const baseContext: ConceptDistributionContext = {
    activeEligibleParticipantIds,
    participantItemSubtotalsCents,
    percentageBaseCents: itemsSubtotalCents,
    equalDistributionScope,
  };

  // Pass 1: resolve discounts first so post-discount net base is known if needed.
  for (const discount of discountConcepts) {
    const resolved = distributeAdditionalConcept(discount, baseContext);
    breakdownsById.set(discount.id, resolved);
    discountsTotalCents += resolved.resolvedAmountCents;
    unallocatedTotalCents += resolved.unallocatedCents;

    for (const [participantId, share] of Object.entries(resolved.perParticipant)) {
      perParticipantDiscounts[participantId] =
        (perParticipantDiscounts[participantId] ?? 0) + share.allocatedCents;
      // Discounts subtract from total due, so +1 discount cent means -1 on net participant charge.
      perParticipantSignedAdjustment[participantId] =
        (perParticipantSignedAdjustment[participantId] ?? 0) - share.centAdjustmentCents;
    }
  }

  // Pass 2: compute non-discount concepts (`tax`, `tip`, `other`).
  let surchargePercentageBase = itemsSubtotalCents;
  let surchargeWeightsOverride: Record<string, Cents> | undefined;

  if (percentageOrder === "discount_then_tip" && discountsTotalCents > 0) {
    surchargePercentageBase = Math.max(0, itemsSubtotalCents - discountsTotalCents);

    const netWeights: Record<string, Cents> = {};
    let positiveNetWeightSum = 0;
    for (const [participantId, itemSubtotal] of Object.entries(participantItemSubtotalsCents)) {
      const net = Math.max(0, itemSubtotal - (perParticipantDiscounts[participantId] ?? 0));
      netWeights[participantId] = net;
      positiveNetWeightSum += net;
    }

    if (positiveNetWeightSum > 0) {
      surchargeWeightsOverride = netWeights;
    }
  }

  const surchargeContext: ConceptDistributionContext = {
    activeEligibleParticipantIds,
    participantItemSubtotalsCents,
    proportionalWeightsOverrideCents: surchargeWeightsOverride,
    percentageBaseCents: surchargePercentageBase,
    equalDistributionScope,
  };

  for (const concept of surchargeConcepts) {
    const resolved = distributeAdditionalConcept(concept, surchargeContext);
    breakdownsById.set(concept.id, resolved);
    unallocatedTotalCents += resolved.unallocatedCents;

    if (concept.conceptType === "tax") {
      taxesTotalCents += resolved.resolvedAmountCents;
    } else if (concept.conceptType === "tip") {
      tipsTotalCents += resolved.resolvedAmountCents;
    } else {
      othersTotalCents += resolved.resolvedAmountCents;
    }

    for (const [participantId, share] of Object.entries(resolved.perParticipant)) {
      if (concept.conceptType === "tax") {
        perParticipantTaxes[participantId] =
          (perParticipantTaxes[participantId] ?? 0) + share.allocatedCents;
      } else if (concept.conceptType === "tip") {
        perParticipantTips[participantId] =
          (perParticipantTips[participantId] ?? 0) + share.allocatedCents;
      } else {
        perParticipantOthers[participantId] =
          (perParticipantOthers[participantId] ?? 0) + share.allocatedCents;
      }

      perParticipantSignedAdjustment[participantId] =
        (perParticipantSignedAdjustment[participantId] ?? 0) + share.centAdjustmentCents;
    }
  }

  // Preserve caller's original concept ordering in output.
  const orderedBreakdowns = concepts
    .map((c) => breakdownsById.get(c.id))
    .filter((b): b is AllocatedConceptBreakdown => b !== undefined);

  return {
    breakdowns: orderedBreakdowns,
    taxesTotalCents,
    tipsTotalCents,
    othersTotalCents,
    discountsTotalCents,
    unallocatedTotalCents,
    perParticipantTaxesCents: perParticipantTaxes,
    perParticipantTipsCents: perParticipantTips,
    perParticipantOthersCents: perParticipantOthers,
    perParticipantDiscountsCents: perParticipantDiscounts,
    perParticipantSignedCentAdjustmentCents: perParticipantSignedAdjustment,
  };
}
