import {
  aggregateManualExpenses,
  resolveAdditionalConceptGroup,
} from "@/features/balances/services/additional-concepts";
import {
  FinancialDomainError,
  calculateProductItemAllocation,
} from "@/features/balances/services/amount-calculator";
import type {
  AdditionalConceptInput,
  FinancialPolicyConfig,
  ManualExpenseInput,
  ParticipantProductCharge,
  ParticipantTicketBreakdown,
  ProductItemAllocationBreakdown,
  TicketBalanceResult,
  TicketCalculationInput,
} from "@/features/balances/types/financial";
import type { RoomParticipantEntity } from "@/features/participants/types/participant-policy";
import type { Cents } from "@/features/products/types/product";

export interface TicketBalanceComputation {
  summary: TicketBalanceResult;
  participantBreakdowns: Readonly<Record<string, ParticipantTicketBreakdown>>;
  /** Net item subtotals (`explicit + leftover`) per participant on this ticket. */
  participantItemSubtotalsCents: Readonly<Record<string, Cents>>;
}

/**
 * Pure per-ticket balance engine: calculates product allocations (explicit + automatic leftover),
 * ticket-level manual expenses, ticket-level additional concepts, and declared total checks.
 */
export function calculateTicketBalance(params: {
  ticketInput: TicketCalculationInput;
  roomParticipantsById: ReadonlyMap<string, RoomParticipantEntity>;
  ticketManualExpenses: readonly ManualExpenseInput[];
  ticketConcepts: readonly AdditionalConceptInput[];
  policy: FinancialPolicyConfig;
}): TicketBalanceComputation {
  const { ticketInput, roomParticipantsById, ticketManualExpenses, ticketConcepts, policy } =
    params;
  if (policy.equalDistributionScope !== "all_eligible_active") {
    throw new FinancialDomainError(
      "UNSUPPORTED_EQUAL_DISTRIBUTION_SCOPE",
      `La política confirmada de TicketShare exige equalDistributionScope = 'all_eligible_active' (recibido: '${policy.equalDistributionScope}').`,
    );
  }
  const { ticket, eligibleParticipants, products, consumptions } = ticketInput;

  const eligibleParticipantIds = new Set<string>();
  const activeEligibleParticipantIds: string[] = [];

  for (const row of eligibleParticipants) {
    if (row.ticketId !== ticket.id) {
      throw new FinancialDomainError(
        "TICKET_ELIGIBILITY_MISMATCH",
        `Registro de elegibilidad "${row.participantId}" no coincide con el ticket "${ticket.id}".`,
      );
    }
    if (!row.isEligible) continue;

    const participant = roomParticipantsById.get(row.participantId);
    if (!participant) {
      throw new FinancialDomainError(
        "UNKNOWN_TICKET_PARTICIPANT",
        `El participante "${row.participantId}" no pertenece a la sala.`,
      );
    }

    eligibleParticipantIds.add(row.participantId);
    if (participant.status === "active") {
      activeEligibleParticipantIds.push(row.participantId);
    }
  }

  const sortedProducts = [...products].sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) {
      return a.displayOrder - b.displayOrder;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const knownProductIds = new Set(sortedProducts.map((p) => p.id));
  for (const consumption of consumptions) {
    if (consumption.ticketId !== ticket.id) {
      throw new FinancialDomainError(
        "CONSUMPTION_TICKET_MISMATCH",
        `El consumo "${consumption.id}" pertenece a otro ticket ("${consumption.ticketId}").`,
      );
    }
    if (!knownProductIds.has(consumption.ticketItemId)) {
      throw new FinancialDomainError(
        "ORPHAN_CONSUMPTION_ITEM",
        `El consumo "${consumption.id}" referencia un producto inexistente ("${consumption.ticketItemId}").`,
      );
    }
  }

  const productBreakdowns: ProductItemAllocationBreakdown[] = [];
  const perParticipantProducts = new Map<string, ParticipantProductCharge[]>();
  const perParticipantExplicitCents: Record<string, Cents> = {};
  const perParticipantLeftoverCents: Record<string, Cents> = {};
  const perParticipantItemTotalCents: Record<string, Cents> = {};
  const perParticipantItemAdjustment: Record<string, Cents> = {};

  let itemsSubtotalCents = 0;
  let explicitItemsSubtotalCents = 0;
  let leftoverItemsSubtotalCents = 0;
  let unassignedItemsCents = 0;

  for (const product of sortedProducts) {
    if (product.ticketId !== ticket.id) {
      throw new FinancialDomainError(
        "PRODUCT_TICKET_MISMATCH",
        `El producto "${product.id}" pertenece a otro ticket ("${product.ticketId}").`,
      );
    }

    const itemConsumptions = consumptions.filter((c) => c.ticketItemId === product.id);
    const allocation = calculateProductItemAllocation({
      product,
      consumptions: itemConsumptions,
      eligibleParticipantIds,
      activeEligibleParticipantIds,
    });

    productBreakdowns.push(allocation);
    itemsSubtotalCents += allocation.totalPriceCents;
    explicitItemsSubtotalCents += allocation.explicitPoolCents;
    leftoverItemsSubtotalCents += allocation.leftoverPoolCents - allocation.unassignedCents;
    unassignedItemsCents += allocation.unassignedCents;

    for (const [participantId, charge] of Object.entries(allocation.participantCharges)) {
      const existing = perParticipantProducts.get(participantId) ?? [];
      existing.push(charge);
      perParticipantProducts.set(participantId, existing);

      perParticipantExplicitCents[participantId] =
        (perParticipantExplicitCents[participantId] ?? 0) + charge.explicitCents;
      perParticipantLeftoverCents[participantId] =
        (perParticipantLeftoverCents[participantId] ?? 0) + charge.leftoverCents;
      perParticipantItemTotalCents[participantId] =
        (perParticipantItemTotalCents[participantId] ?? 0) + charge.totalCents;
      perParticipantItemAdjustment[participantId] =
        (perParticipantItemAdjustment[participantId] ?? 0) +
        charge.explicitCentAdjustmentCents +
        charge.leftoverCentAdjustmentCents;
    }
  }

  const manualSummary = aggregateManualExpenses(ticketManualExpenses);

  const conceptsSummary = resolveAdditionalConceptGroup({
    concepts: ticketConcepts,
    activeEligibleParticipantIds,
    participantItemSubtotalsCents: perParticipantItemTotalCents,
    itemsSubtotalCents,
    equalDistributionScope: policy.equalDistributionScope,
    percentageOrder: "independent_items_subtotal",
  });

  const participatingIdsInTicket = new Set<string>([
    ...activeEligibleParticipantIds,
    ...Object.keys(perParticipantItemTotalCents),
    ...Object.keys(manualSummary.perParticipantCents),
    ...Object.keys(conceptsSummary.perParticipantTaxesCents),
    ...Object.keys(conceptsSummary.perParticipantTipsCents),
    ...Object.keys(conceptsSummary.perParticipantOthersCents),
    ...Object.keys(conceptsSummary.perParticipantDiscountsCents),
  ]);

  const participantBreakdowns: Record<string, ParticipantTicketBreakdown> = {};
  const perParticipantTotalsCents: Record<string, Cents> = {};

  for (const participantId of participatingIdsInTicket) {
    const explicitItemsCents = perParticipantExplicitCents[participantId] ?? 0;
    const leftoverItemsCents = perParticipantLeftoverCents[participantId] ?? 0;
    const itemsTotal = explicitItemsCents + leftoverItemsCents;
    const manualExpensesCents = manualSummary.perParticipantCents[participantId] ?? 0;
    const taxesCents = conceptsSummary.perParticipantTaxesCents[participantId] ?? 0;
    const tipsCents = conceptsSummary.perParticipantTipsCents[participantId] ?? 0;
    const othersCents = conceptsSummary.perParticipantOthersCents[participantId] ?? 0;
    const discountsCents = conceptsSummary.perParticipantDiscountsCents[participantId] ?? 0;
    const centAdjustmentCents =
      (perParticipantItemAdjustment[participantId] ?? 0) +
      (conceptsSummary.perParticipantSignedCentAdjustmentCents[participantId] ?? 0);

    const netTicketTotal = Math.max(
      0,
      itemsTotal + manualExpensesCents + taxesCents + tipsCents + othersCents - discountsCents,
    );

    perParticipantTotalsCents[participantId] = netTicketTotal;
    participantBreakdowns[participantId] = {
      ticketId: ticket.id,
      ticketTitle: ticket.title,
      explicitItemsCents,
      leftoverItemsCents,
      itemsTotalCents: itemsTotal,
      manualExpensesCents,
      taxesCents,
      tipsCents,
      othersCents,
      discountsCents,
      centAdjustmentCents,
      totalCents: netTicketTotal,
      products: perParticipantProducts.get(participantId) ?? [],
    };
  }

  const computedGrandTotalCents = Math.max(
    0,
    itemsSubtotalCents +
      manualSummary.totalCents +
      conceptsSummary.taxesTotalCents +
      conceptsSummary.tipsTotalCents +
      conceptsSummary.othersTotalCents -
      conceptsSummary.discountsTotalCents,
  );

  const declaredTotalCents = ticket.declaredTotalCents ?? null;
  const declaredDiscrepancyCents =
    declaredTotalCents !== null ? computedGrandTotalCents - declaredTotalCents : null;

  return {
    summary: {
      ticketId: ticket.id,
      ticketTitle: ticket.title,
      itemsSubtotalCents,
      explicitItemsSubtotalCents,
      leftoverItemsSubtotalCents,
      unassignedItemsCents,
      manualExpensesTotalCents: manualSummary.totalCents,
      taxesTotalCents: conceptsSummary.taxesTotalCents,
      tipsTotalCents: conceptsSummary.tipsTotalCents,
      othersTotalCents: conceptsSummary.othersTotalCents,
      discountsTotalCents: conceptsSummary.discountsTotalCents,
      unallocatedConceptsCents: conceptsSummary.unallocatedTotalCents,
      computedGrandTotalCents,
      declaredTotalCents,
      declaredDiscrepancyCents,
      productBreakdowns,
      conceptBreakdowns: conceptsSummary.breakdowns,
      perParticipantTotalsCents,
    },
    participantBreakdowns,
    participantItemSubtotalsCents: perParticipantItemTotalCents,
  };
}
