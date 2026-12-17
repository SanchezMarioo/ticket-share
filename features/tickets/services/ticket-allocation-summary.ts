import { calculateProductItemAllocation } from "@/features/balances/services/amount-calculator";
import type { ItemConsumptionEntry } from "@/features/consumptions/types/consumption";
import type { ProductLineItem } from "@/features/products/types/product";
import type {
  TicketItemAllocationSummary,
  TicketItemConsumptionSummary,
} from "@/features/tickets/types/ticket-domain";

/**
 * Computes exact explicit vs automatic leftover allocation for a ticket item
 * using the pure financial engine (`calculateProductItemAllocation`) without
 * creating a parallel rounding or distribution algorithm.
 */
export function buildTicketItemAllocationSummary(params: {
  item: {
    id: string;
    ticketId: string;
    name: string;
    note: string | null;
    unitPriceCents: number;
    quantity: number;
    unitOfMeasure: string;
    grossTotalCents: number | null;
    lineDiscountCents: number;
    totalPriceCents: number;
    promoLabel: string | null;
    displayOrder: number;
  };
  consumptions: readonly TicketItemConsumptionSummary[];
  eligibleParticipantIds: readonly string[];
}): TicketItemAllocationSummary {
  const { item, consumptions, eligibleParticipantIds } = params;

  const product: ProductLineItem = {
    id: item.id,
    ticketId: item.ticketId,
    name: item.name,
    note: item.note,
    unitPriceCents: item.unitPriceCents,
    quantity: item.quantity,
    unitOfMeasure: item.unitOfMeasure,
    grossTotalCents: item.grossTotalCents,
    lineDiscountCents: item.lineDiscountCents,
    totalPriceCents: item.totalPriceCents,
    promoLabel: item.promoLabel,
    displayOrder: item.displayOrder,
  };

  const mappedConsumptions: ItemConsumptionEntry[] = consumptions.map((entry) => ({
    id: entry.id,
    ticketItemId: entry.ticketItemId,
    ticketId: item.ticketId,
    participantId: entry.participantId,
    quantity: entry.quantity,
    source: entry.assignmentSource,
    status: entry.allocationStatus,
  }));

  const eligibleSet = new Set<string>([
    ...eligibleParticipantIds,
    ...consumptions.map((c) => c.participantId),
  ]);

  const breakdown = calculateProductItemAllocation({
    product,
    consumptions: mappedConsumptions,
    eligibleParticipantIds: eligibleSet,
    activeEligibleParticipantIds: eligibleParticipantIds,
  });

  const participantShares = Object.entries(breakdown.participantCharges).map(
    ([participantId, charge]) => ({
      participantId,
      explicitCents: charge.explicitCents,
      leftoverCents: charge.leftoverCents,
      totalCents: charge.totalCents,
    }),
  );

  const leftoverAmounts = eligibleParticipantIds.map(
    (pid) => breakdown.participantCharges[pid]?.leftoverCents ?? 0,
  );
  const leftoverPerEligibleRangeCents: [number, number] | null =
    eligibleParticipantIds.length > 0 && leftoverAmounts.length > 0
      ? [Math.min(...leftoverAmounts), Math.max(...leftoverAmounts)]
      : null;

  return {
    assignedQuantity: breakdown.explicitAssignedQuantity,
    leftoverQuantity: breakdown.leftoverQuantity,
    explicitPoolCents: breakdown.explicitPoolCents,
    leftoverPoolCents: breakdown.leftoverPoolCents,
    leftoverPerEligibleRangeCents,
    unassignedCents: breakdown.unassignedCents,
    participantShares,
  };
}
