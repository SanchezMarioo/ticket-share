import type {
  ConceptsResolutionResult,
  ManualExpensesSummary,
} from "@/features/balances/services/additional-concepts";
import type { TicketBalanceComputation } from "@/features/balances/services/ticket-balance";
import type {
  ParticipantBalanceSummary,
  ParticipantTicketBreakdown,
} from "@/features/balances/types/financial";
import type { RoomParticipantEntity } from "@/features/participants/types/participant-policy";
import type { Cents } from "@/features/products/types/product";

/**
 * Pure per-participant aggregator combining ticket-scoped breakdowns,
 * room-global manual expenses, and room-global additional concepts.
 */
export function buildParticipantBalances(params: {
  participants: readonly RoomParticipantEntity[];
  ticketComputations: readonly TicketBalanceComputation[];
  globalManualExpenses: ManualExpensesSummary;
  globalConcepts: ConceptsResolutionResult;
}): readonly ParticipantBalanceSummary[] {
  const { participants, ticketComputations, globalManualExpenses, globalConcepts } = params;

  return participants.map((participant) => {
    let explicitItemsCents = 0;
    let leftoverItemsCents = 0;
    let ticketManualExpensesCents = 0;
    let ticketTaxesCents = 0;
    let ticketTipsCents = 0;
    let ticketOthersCents = 0;
    let ticketDiscountsCents = 0;
    let ticketAdjustmentsCents = 0;

    const ticketBreakdowns: ParticipantTicketBreakdown[] = [];

    for (const computation of ticketComputations) {
      const breakdown = computation.participantBreakdowns[participant.id];
      if (!breakdown) continue;

      const hasActivityInTicket =
        breakdown.products.length > 0 ||
        breakdown.totalCents > 0 ||
        breakdown.discountsCents > 0 ||
        breakdown.manualExpensesCents > 0;

      if (hasActivityInTicket) {
        ticketBreakdowns.push(breakdown);
      }

      explicitItemsCents += breakdown.explicitItemsCents;
      leftoverItemsCents += breakdown.leftoverItemsCents;
      ticketManualExpensesCents += breakdown.manualExpensesCents;
      ticketTaxesCents += breakdown.taxesCents;
      ticketTipsCents += breakdown.tipsCents;
      ticketOthersCents += breakdown.othersCents;
      ticketDiscountsCents += breakdown.discountsCents;
      ticketAdjustmentsCents += breakdown.centAdjustmentCents;
    }

    const globalManualExpensesCents = globalManualExpenses.perParticipantCents[participant.id] ?? 0;
    const globalTaxesCents = globalConcepts.perParticipantTaxesCents[participant.id] ?? 0;
    const globalTipsCents = globalConcepts.perParticipantTipsCents[participant.id] ?? 0;
    const globalOthersCents = globalConcepts.perParticipantOthersCents[participant.id] ?? 0;
    const globalDiscountsCents = globalConcepts.perParticipantDiscountsCents[participant.id] ?? 0;
    const globalAdjustmentCents =
      globalConcepts.perParticipantSignedCentAdjustmentCents[participant.id] ?? 0;

    const itemsTotalCents = explicitItemsCents + leftoverItemsCents;
    const manualExpensesCents = ticketManualExpensesCents + globalManualExpensesCents;
    const taxesCents = ticketTaxesCents + globalTaxesCents;
    const tipsCents = ticketTipsCents + globalTipsCents;
    const othersCents = ticketOthersCents + globalOthersCents;
    const discountsCents = ticketDiscountsCents + globalDiscountsCents;
    const centAdjustmentCents = ticketAdjustmentsCents + globalAdjustmentCents;

    const grossPositiveCents: Cents =
      itemsTotalCents + manualExpensesCents + taxesCents + tipsCents + othersCents;
    const rawTotal = grossPositiveCents - discountsCents;
    const discountExcessClampedCents = rawTotal < 0 ? Math.abs(rawTotal) : 0;
    const totalDueCents = Math.max(0, rawTotal);

    return {
      participantId: participant.id,
      displayName: participant.displayName,
      status: participant.status,
      kind: participant.kind,
      explicitItemsCents,
      leftoverItemsCents,
      itemsTotalCents,
      manualExpensesCents,
      taxesCents,
      tipsCents,
      othersCents,
      discountsCents,
      centAdjustmentCents,
      discountExcessClampedCents,
      totalDueCents,
      ticketBreakdowns,
      globalManualExpensesCents,
      globalTaxesCents,
      globalTipsCents,
      globalOthersCents,
      globalDiscountsCents,
    };
  });
}
