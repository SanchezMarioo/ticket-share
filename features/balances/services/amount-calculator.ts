import {
  allocateCentsByWeights,
  allocateCentsEqually,
} from "@/features/balances/services/cent-allocation";
import type {
  ParticipantProductCharge,
  ProductItemAllocationBreakdown,
} from "@/features/balances/types/financial";
import { evaluateItemConsumptionState } from "@/features/consumptions/services/consumption-allocation";
import type { ItemConsumptionEntry } from "@/features/consumptions/types/consumption";
import {
  fromQuantityTenThousandths,
  toQuantityTenThousandths,
} from "@/features/products/services/product-valuation";
import type { Cents, ProductLineItem } from "@/features/products/types/product";

const PERCENTAGE_SCALE_FACTOR = BigInt(10_000);
const PERCENTAGE_DENOMINATOR = BigInt(1_000_000);
const ZERO_BIGINT = BigInt(0);
const ONE_BIGINT = BigInt(1);
const TWO_BIGINT = BigInt(2);

export class FinancialDomainError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "FinancialDomainError";
    this.code = code;
  }
}

/**
 * Computes exact integer cents for a percentage over a non-negative integer cent base
 * using BigInt half-up rounding (`(base * scaledPct + 500_000) / 1_000_000`).
 */
export function computePercentageAmountCents(baseCents: Cents, percentageValue: number): Cents {
  if (!Number.isSafeInteger(baseCents) || baseCents < 0) {
    throw new FinancialDomainError(
      "INVALID_BASE_CENTS",
      `La base imponible debe ser un entero no negativo en céntimos (recibido: ${baseCents}).`,
    );
  }
  if (!Number.isFinite(percentageValue) || percentageValue < 0 || percentageValue > 100) {
    throw new FinancialDomainError(
      "INVALID_PERCENTAGE",
      `El porcentaje debe situarse entre 0 y 100 (recibido: ${percentageValue}).`,
    );
  }

  const normalized = percentageValue.toFixed(4);
  const [wholePart = "0", fracPart = "0000"] = normalized.split(".");
  const scaledPercentage =
    BigInt(wholePart) * PERCENTAGE_SCALE_FACTOR + BigInt(fracPart.padEnd(4, "0").slice(0, 4));

  const product = BigInt(baseCents) * scaledPercentage;
  const rounded = (product + PERCENTAGE_DENOMINATOR / TWO_BIGINT) / PERCENTAGE_DENOMINATOR;
  const result = Number(rounded);

  if (!Number.isSafeInteger(result)) {
    throw new FinancialDomainError(
      "SAFE_INTEGER_OVERFLOW",
      "El importe porcentual excede el rango entero seguro.",
    );
  }

  return result;
}

/**
 * Splits a product's `totalPriceCents` between explicit consumptions and automatic leftover shares
 * (Rule 7) without float arithmetic or double-counting.
 */
export function calculateProductItemAllocation(params: {
  product: ProductLineItem;
  consumptions: readonly ItemConsumptionEntry[];
  eligibleParticipantIds: ReadonlySet<string>;
  activeEligibleParticipantIds: readonly string[];
}): ProductItemAllocationBreakdown {
  const { product, consumptions, eligibleParticipantIds, activeEligibleParticipantIds } = params;

  const state = evaluateItemConsumptionState({
    product,
    consumptions,
    eligibleParticipantIds,
    activeEligibleParticipantIds,
  });

  if (state.errors.length > 0) {
    const firstError = state.errors[0];
    throw new FinancialDomainError(
      firstError?.code ?? "CONSUMPTION_VALIDATION_ERROR",
      firstError?.message ?? "Error de validación en consumos del producto.",
    );
  }

  const totalUnits = state.totalProductUnitsTenThousandths;
  if (totalUnits <= ZERO_BIGINT) {
    throw new FinancialDomainError(
      "INVALID_PRODUCT_QUANTITY",
      `El producto "${product.name}" debe tener cantidad mayor que cero.`,
    );
  }
  const explicitUnits = state.explicitAssignedUnitsTenThousandths;
  const totalNetCentsBig = BigInt(product.totalPriceCents);

  // Compute monetary share for explicit portion using exact BigInt half-up rounding;
  // leftover receives the exact complement so `explicitPool + leftoverPool === totalPriceCents`.
  const explicitPoolCents =
    explicitUnits === totalUnits
      ? product.totalPriceCents
      : Number((totalNetCentsBig * explicitUnits + totalUnits / TWO_BIGINT) / totalUnits);

  const leftoverPoolCents = product.totalPriceCents - explicitPoolCents;

  const explicitAllocation = allocateCentsByWeights(
    explicitPoolCents,
    state.explicitEntries.map((entry) => ({
      id: entry.participantId,
      weight: toQuantityTenThousandths(entry.quantity),
    })),
  );

  const leftoverRecipientIds = state.leftoverRecipientIds;
  const hasLeftoverToDistribute =
    leftoverPoolCents > 0 || state.leftoverUnitsTenThousandths > ZERO_BIGINT;
  const leftoverAllocation =
    hasLeftoverToDistribute && leftoverRecipientIds.length > 0
      ? allocateCentsEqually(leftoverPoolCents, leftoverRecipientIds)
      : {
          totalRequestedCents: leftoverPoolCents,
          totalAllocatedCents: 0,
          unallocatedCents: leftoverPoolCents,
          sharesById: {} as Record<
            string,
            { id: string; baseCents: number; centAdjustmentCents: number; allocatedCents: number }
          >,
        };

  // Distribute leftover scaled quantity units identically so per-participant breakdown sums cleanly.
  const leftoverQtyByParticipant = new Map<string, number>();
  if (state.leftoverUnitsTenThousandths > ZERO_BIGINT && leftoverRecipientIds.length > 0) {
    const sortedRecipientIds = [...leftoverRecipientIds].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    const countBig = BigInt(sortedRecipientIds.length);
    const baseUnits = state.leftoverUnitsTenThousandths / countBig;
    const remUnits = Number(state.leftoverUnitsTenThousandths % countBig);

    for (let i = 0; i < sortedRecipientIds.length; i += 1) {
      const recipientId = sortedRecipientIds[i];
      if (!recipientId) continue;
      const unitsForRecipient = baseUnits + (i < remUnits ? ONE_BIGINT : ZERO_BIGINT);
      leftoverQtyByParticipant.set(recipientId, fromQuantityTenThousandths(unitsForRecipient));
    }
  }

  const allParticipantIds = new Set<string>([
    ...state.explicitEntries.map((e) => e.participantId),
    ...(leftoverRecipientIds.length > 0 && hasLeftoverToDistribute ? leftoverRecipientIds : []),
  ]);

  const participantCharges: Record<string, ParticipantProductCharge> = {};
  const explicitQtyMap = new Map(
    state.explicitEntries.map((entry) => [entry.participantId, entry.quantity]),
  );

  for (const participantId of allParticipantIds) {
    const explicitShare = explicitAllocation.sharesById[participantId];
    const leftoverShare = leftoverAllocation.sharesById[participantId];

    const explicitCents = explicitShare?.allocatedCents ?? 0;
    const explicitAdjustment = explicitShare?.centAdjustmentCents ?? 0;
    const leftoverCents = leftoverShare?.allocatedCents ?? 0;
    const leftoverAdjustment = leftoverShare?.centAdjustmentCents ?? 0;

    participantCharges[participantId] = {
      productId: product.id,
      productName: product.name,
      promoLabel: product.promoLabel ?? null,
      explicitQuantity: explicitQtyMap.get(participantId) ?? 0,
      explicitCents,
      explicitCentAdjustmentCents: explicitAdjustment,
      leftoverQuantity: leftoverQtyByParticipant.get(participantId) ?? 0,
      leftoverCents,
      leftoverCentAdjustmentCents: leftoverAdjustment,
      totalCents: explicitCents + leftoverCents,
    };
  }

  return {
    productId: product.id,
    ticketId: product.ticketId,
    totalPriceCents: product.totalPriceCents,
    explicitPoolCents,
    leftoverPoolCents,
    unassignedCents: leftoverAllocation.unallocatedCents + explicitAllocation.unallocatedCents,
    explicitAssignedQuantity: state.explicitAssignedQuantity,
    leftoverQuantity: state.leftoverQuantity,
    participantCharges,
  };
}
