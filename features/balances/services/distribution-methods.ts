import {
  FinancialDomainError,
  computePercentageAmountCents,
} from "@/features/balances/services/amount-calculator";
import {
  allocateCentsByWeights,
  allocateCentsEqually,
} from "@/features/balances/services/cent-allocation";
import type {
  AdditionalConceptInput,
  AllocatedConceptBreakdown,
  EqualDistributionScope,
} from "@/features/balances/types/financial";
import type { Cents } from "@/features/products/types/product";

export interface ConceptDistributionContext {
  /** Active participants eligible in this concept's scope (ticket or whole room). */
  activeEligibleParticipantIds: readonly string[];
  /** Net item subtotal cents per participant in this scope (explicit + automatic leftover). */
  participantItemSubtotalsCents: Readonly<Record<string, Cents>>;
  /** Optional custom weights override (e.g. post-discount net weights when `discount_then_tip` applies). */
  proportionalWeightsOverrideCents?: Readonly<Record<string, Cents>>;
  /** Total integer cent base for percentage calculation in this scope. */
  percentageBaseCents: Cents;
  equalDistributionScope: EqualDistributionScope;
}

/**
 * Selects which active eligible participants receive equal shares under the configurable
 * `EqualDistributionScope` policy (pending decision #1).
 */
export function resolveEqualDistributionRecipients(params: {
  activeEligibleParticipantIds: readonly string[];
  participantItemSubtotalsCents: Readonly<Record<string, Cents>>;
  scope: EqualDistributionScope;
}): readonly string[] {
  const uniqueActiveIds = Array.from(new Set(params.activeEligibleParticipantIds));

  if (params.scope === "all_eligible_active") {
    return uniqueActiveIds;
  }

  return uniqueActiveIds.filter(
    (participantId) => (params.participantItemSubtotalsCents[participantId] ?? 0) > 0,
  );
}

/**
 * Resolves an additional concept's effective cent amount (fixed or percentage)
 * and distributes it cleanly via proportional, equal, or manual method (Rules 11 & 12).
 */
export function distributeAdditionalConcept(
  concept: AdditionalConceptInput,
  context: ConceptDistributionContext,
): AllocatedConceptBreakdown {
  let resolvedAmountCents: Cents;

  if (concept.inputMode === "percentage") {
    if (concept.percentageValue === undefined || concept.percentageValue === null) {
      throw new FinancialDomainError(
        "MISSING_PERCENTAGE_VALUE",
        `El concepto "${concept.label}" requiere percentageValue al usar inputMode = 'percentage'.`,
      );
    }
    resolvedAmountCents = computePercentageAmountCents(
      context.percentageBaseCents,
      concept.percentageValue,
    );
  } else {
    if (concept.amountCents === undefined || concept.amountCents === null) {
      throw new FinancialDomainError(
        "MISSING_AMOUNT_CENTS",
        `El concepto "${concept.label}" requiere amountCents al usar inputMode = 'fixed_amount'.`,
      );
    }
    resolvedAmountCents = concept.amountCents;
  }

  if (concept.distributionMethod === "manual") {
    const manualRows = concept.manualAllocations ?? [];
    const perParticipant: AllocatedConceptBreakdown["perParticipant"] = {};
    const mutableShares: Record<
      string,
      { id: string; baseCents: Cents; centAdjustmentCents: Cents; allocatedCents: Cents }
    > = {};

    let allocatedSum = 0;
    for (const row of manualRows) {
      if (mutableShares[row.participantId]) {
        throw new FinancialDomainError(
          "DUPLICATE_MANUAL_ALLOCATION",
          `Asignación manual duplicada para "${row.participantId}" en concepto "${concept.label}".`,
        );
      }
      mutableShares[row.participantId] = {
        id: row.participantId,
        baseCents: row.amountCents,
        centAdjustmentCents: 0,
        allocatedCents: row.amountCents,
      };
      allocatedSum += row.amountCents;
    }

    if (allocatedSum !== resolvedAmountCents) {
      throw new FinancialDomainError(
        "MANUAL_CONCEPT_SUM_MISMATCH",
        `La suma manual (${allocatedSum}) no coincide con el importe del concepto "${concept.label}" (${resolvedAmountCents}).`,
      );
    }

    Object.assign(perParticipant, mutableShares);

    return {
      conceptId: concept.id,
      ticketId: concept.ticketId,
      conceptType: concept.conceptType,
      label: concept.label,
      distributionMethod: concept.distributionMethod,
      resolvedAmountCents,
      unallocatedCents: 0,
      perParticipant,
    };
  }

  if (concept.distributionMethod === "equal") {
    const recipients = resolveEqualDistributionRecipients({
      activeEligibleParticipantIds: context.activeEligibleParticipantIds,
      participantItemSubtotalsCents: context.participantItemSubtotalsCents,
      scope: context.equalDistributionScope,
    });

    const result = allocateCentsEqually(resolvedAmountCents, recipients);
    return {
      conceptId: concept.id,
      ticketId: concept.ticketId,
      conceptType: concept.conceptType,
      label: concept.label,
      distributionMethod: concept.distributionMethod,
      resolvedAmountCents,
      unallocatedCents: result.unallocatedCents,
      perParticipant: result.sharesById,
    };
  }

  // `proportional`: weight by net item subtotals (or post-discount override when configured)
  const weightSource =
    context.proportionalWeightsOverrideCents ?? context.participantItemSubtotalsCents;
  const candidateIds = Array.from(
    new Set([...context.activeEligibleParticipantIds, ...Object.keys(weightSource)]),
  );

  const zeroWeight = BigInt(0);
  const weightedEntries = candidateIds
    .map((id) => ({
      id,
      weight: BigInt(Math.max(0, weightSource[id] ?? 0)),
    }))
    .filter((entry) => entry.weight > zeroWeight);

  const result = allocateCentsByWeights(resolvedAmountCents, weightedEntries);

  return {
    conceptId: concept.id,
    ticketId: concept.ticketId,
    conceptType: concept.conceptType,
    label: concept.label,
    distributionMethod: concept.distributionMethod,
    resolvedAmountCents,
    unallocatedCents: result.unallocatedCents,
    perParticipant: result.sharesById,
  };
}
