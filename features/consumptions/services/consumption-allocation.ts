import type {
  ItemConsumptionEntry,
  ItemConsumptionState,
  ItemConsumptionValidationError,
  LeftHandlingStrategy,
  ParticipantExitPlan,
  ParticipantExitPolicy,
} from "@/features/consumptions/types/consumption";
import {
  fromQuantityTenThousandths,
  toQuantityTenThousandths,
} from "@/features/products/services/product-valuation";
import type { ProductLineItem } from "@/features/products/types/product";

/**
 * Checks whether adding or updating a participant's consumption for a product keeps the sum
 * within `product.quantity` using exact ten-thousandth BigInt arithmetic (Rule 6).
 */
export function canAssignConsumptionQuantity(
  productQuantity: number,
  currentConsumptions: readonly ItemConsumptionEntry[],
  targetParticipantId: string,
  nextQuantity: number,
): { allowed: boolean; remainingAfterUpdate: number; reason?: string } {
  const totalUnits = toQuantityTenThousandths(productQuantity);

  let otherUnits = BigInt(0);
  for (const entry of currentConsumptions) {
    if (entry.participantId !== targetParticipantId) {
      otherUnits += toQuantityTenThousandths(entry.quantity);
    }
  }

  if (!Number.isFinite(nextQuantity) || nextQuantity < 0) {
    const remainingBefore =
      otherUnits <= totalUnits ? fromQuantityTenThousandths(totalUnits - otherUnits) : 0;
    return {
      allowed: false,
      remainingAfterUpdate: remainingBefore,
      reason: "La cantidad consumida no puede ser negativa.",
    };
  }

  const nextUnits = toQuantityTenThousandths(nextQuantity);
  const nextTotal = otherUnits + nextUnits;
  if (nextTotal > totalUnits) {
    return {
      allowed: false,
      remainingAfterUpdate: 0,
      reason: "La suma de consumos excede la cantidad total disponible del producto.",
    };
  }

  return {
    allowed: true,
    remainingAfterUpdate: fromQuantityTenThousandths(totalUnits - nextTotal),
  };
}

/**
 * Computes the explicit vs unassigned leftover consumption state for a single product line item.
 * Guarantees Rule 6 (no over-allocation), Rule 7 (remaining portion only, zero double-counting),
 * and Rule 8 (ticket participant eligibility).
 */
export function evaluateItemConsumptionState(params: {
  product: ProductLineItem;
  consumptions: readonly ItemConsumptionEntry[];
  /** All participants eligible on the ticket (includes 'left' members if frozen consumptions kept). */
  eligibleParticipantIds: ReadonlySet<string>;
  /** Active eligible participants on the ticket who receive automatic leftover quantities. */
  activeEligibleParticipantIds: readonly string[];
}): ItemConsumptionState {
  const { product, consumptions, eligibleParticipantIds, activeEligibleParticipantIds } = params;

  const errors: ItemConsumptionValidationError[] = [];
  const totalProductUnits = toQuantityTenThousandths(product.quantity);

  let explicitUnits = BigInt(0);
  const seenParticipants = new Set<string>();
  const validEntries: ItemConsumptionEntry[] = [];

  for (const entry of consumptions) {
    if (entry.ticketItemId !== product.id || entry.ticketId !== product.ticketId) {
      errors.push({
        code: "MISMATCHED_PRODUCT_OR_TICKET",
        participantId: entry.participantId,
        message: `El consumo "${entry.id}" no corresponde al producto "${product.id}" y ticket "${product.ticketId}".`,
      });
      continue;
    }

    if (!eligibleParticipantIds.has(entry.participantId)) {
      errors.push({
        code: "INELIGIBLE_PARTICIPANT",
        participantId: entry.participantId,
        message: `El participante "${entry.participantId}" no es elegible en el ticket "${product.ticketId}".`,
      });
      continue;
    }

    if (seenParticipants.has(entry.participantId)) {
      errors.push({
        code: "MISMATCHED_PRODUCT_OR_TICKET",
        participantId: entry.participantId,
        message: `Consumo duplicado para el participante "${entry.participantId}" en el producto "${product.id}".`,
      });
      continue;
    }

    if (!Number.isFinite(entry.quantity) || entry.quantity <= 0) {
      errors.push({
        code: "INVALID_QUANTITY",
        participantId: entry.participantId,
        message: `La cantidad consumida por "${entry.participantId}" debe ser mayor que cero (recibido: ${entry.quantity}).`,
      });
      continue;
    }

    seenParticipants.add(entry.participantId);

    explicitUnits += toQuantityTenThousandths(entry.quantity);
    validEntries.push(entry);
  }

  if (explicitUnits > totalProductUnits) {
    errors.push({
      code: "OVER_ALLOCATED",
      message: `Los consumos asignados en "${product.name}" superan la cantidad disponible (${product.quantity}).`,
    });
  }

  const safeExplicitUnits = explicitUnits <= totalProductUnits ? explicitUnits : totalProductUnits;
  const leftoverUnits = totalProductUnits - safeExplicitUnits;

  const uniqueActiveRecipients = Array.from(new Set(activeEligibleParticipantIds)).filter((id) =>
    eligibleParticipantIds.has(id),
  );

  return {
    ticketItemId: product.id,
    totalProductQuantity: product.quantity,
    totalProductUnitsTenThousandths: totalProductUnits,
    explicitAssignedQuantity: fromQuantityTenThousandths(safeExplicitUnits),
    explicitAssignedUnitsTenThousandths: safeExplicitUnits,
    leftoverQuantity: fromQuantityTenThousandths(leftoverUnits),
    leftoverUnitsTenThousandths: leftoverUnits,
    explicitEntries: validEntries,
    leftoverRecipientIds: uniqueActiveRecipients,
    errors,
  };
}

/**
 * Pure planner applying Rule 9 when a participant leaves a room, respecting configurable
 * handling of pre-existing `manual_expense_allocations`.
 */
export function planParticipantExit(params: {
  participantId: string;
  strategy: LeftHandlingStrategy;
  participantConsumptions: readonly ItemConsumptionEntry[];
  hasManualExpenseAllocations: boolean;
  policy: ParticipantExitPolicy;
}): ParticipantExitPlan {
  const { participantId, strategy, participantConsumptions, hasManualExpenseAllocations, policy } =
    params;

  const owned = participantConsumptions.filter((c) => c.participantId === participantId);

  if (strategy === "keep_consumptions") {
    const frozen = owned.map((entry) => ({
      ...entry,
      status: "frozen" as const,
    }));

    return {
      participantId,
      strategy,
      updatedConsumptions: frozen,
      releasedConsumptionIds: [],
      frozenConsumptionIds: frozen.map((c) => c.id),
      requiresManualExpenseReassignment: false,
      preservesManualExpenseAllocations: true,
    };
  }

  // `release_consumptions` and `redistribute_remaining` return explicit product units
  // back into the item's automatic leftover pool. Manual allocations depend on configurable policy.
  const requiresManualReassignment =
    hasManualExpenseAllocations && policy.manualExpensesOnRelease === "require_manual_reassignment";

  return {
    participantId,
    strategy,
    updatedConsumptions: [],
    releasedConsumptionIds: owned.map((c) => c.id),
    frozenConsumptionIds: [],
    requiresManualExpenseReassignment: requiresManualReassignment,
    preservesManualExpenseAllocations: !requiresManualReassignment,
  };
}
