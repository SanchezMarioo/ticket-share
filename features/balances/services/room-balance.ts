import { roomBalanceCalculationInputSchema } from "@/features/balances/schemas/balance.schema";
import {
  aggregateManualExpenses,
  resolveAdditionalConceptGroup,
} from "@/features/balances/services/additional-concepts";
import { FinancialDomainError } from "@/features/balances/services/amount-calculator";
import { buildParticipantBalances } from "@/features/balances/services/participant-balance";
import {
  calculateTicketBalance,
  type TicketBalanceComputation,
} from "@/features/balances/services/ticket-balance";
import type {
  RoomBalanceCalculationInput,
  RoomBalanceDiagnostic,
  RoomBalanceResult,
} from "@/features/balances/types/financial";
import type { RoomParticipantEntity } from "@/features/participants/types/participant-policy";
import type { Cents } from "@/features/products/types/product";

export interface CalculateRoomBalanceOptions {
  /** Skip Zod re-validation only when input was already validated by caller schema. */
  skipValidation?: boolean;
}

/**
 * Pure global room balance orchestrator.
 *
 * Computes deterministic, zero-float cent balances across multiple tickets, fractional/explicit
 * consumptions, automatic leftover distribution, manual expenses, ticket-scoped concepts,
 * and room-global concepts without external runtime dependencies.
 */
export function calculateRoomBalance(
  input: RoomBalanceCalculationInput,
  options?: CalculateRoomBalanceOptions,
): RoomBalanceResult {
  if (!options?.skipValidation) {
    const parsed = roomBalanceCalculationInputSchema.safeParse(input);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      throw new FinancialDomainError(
        "INVALID_ROOM_BALANCE_INPUT",
        firstIssue?.message ?? "Entrada inválida para el cálculo de balance de sala.",
      );
    }
  }

  if (input.policy.equalDistributionScope !== "all_eligible_active") {
    throw new FinancialDomainError(
      "UNSUPPORTED_EQUAL_DISTRIBUTION_SCOPE",
      `La política confirmada de TicketShare exige equalDistributionScope = 'all_eligible_active' (recibido: '${input.policy.equalDistributionScope}').`,
    );
  }

  const roomParticipantsById = new Map<string, RoomParticipantEntity>();
  const activeRoomParticipantIds: string[] = [];

  for (const participant of input.participants) {
    if (roomParticipantsById.has(participant.id)) {
      throw new FinancialDomainError(
        "DUPLICATE_PARTICIPANT_ID",
        `Participante duplicado en la sala: "${participant.id}".`,
      );
    }
    roomParticipantsById.set(participant.id, participant);
    if (participant.status === "active") {
      activeRoomParticipantIds.push(participant.id);
    }
  }

  const ticketComputations: TicketBalanceComputation[] = [];
  const roomItemsByParticipant: Record<string, Cents> = {};

  let itemsTotalCents = 0;
  let explicitItemsTotalCents = 0;
  let leftoverItemsTotalCents = 0;
  let unassignedItemsTotalCents = 0;
  let ticketManualExpensesTotalCents = 0;
  let ticketTaxesTotalCents = 0;
  let ticketTipsTotalCents = 0;
  let ticketOthersTotalCents = 0;
  let ticketDiscountsTotalCents = 0;
  let unallocatedTicketConceptsCents = 0;

  for (const ticketInput of input.tickets) {
    const ticketId = ticketInput.ticket.id;
    const ticketManualExpenses = input.manualExpenses.filter((e) => e.ticketId === ticketId);
    const ticketConcepts = input.additionalConcepts.filter((c) => c.ticketId === ticketId);

    const computation = calculateTicketBalance({
      ticketInput,
      roomParticipantsById,
      ticketManualExpenses,
      ticketConcepts,
      policy: input.policy,
    });

    ticketComputations.push(computation);

    const s = computation.summary;
    itemsTotalCents += s.itemsSubtotalCents;
    explicitItemsTotalCents += s.explicitItemsSubtotalCents;
    leftoverItemsTotalCents += s.leftoverItemsSubtotalCents;
    unassignedItemsTotalCents += s.unassignedItemsCents;
    ticketManualExpensesTotalCents += s.manualExpensesTotalCents;
    ticketTaxesTotalCents += s.taxesTotalCents;
    ticketTipsTotalCents += s.tipsTotalCents;
    ticketOthersTotalCents += s.othersTotalCents;
    ticketDiscountsTotalCents += s.discountsTotalCents;
    unallocatedTicketConceptsCents += s.unallocatedConceptsCents;

    for (const [participantId, itemSubtotal] of Object.entries(
      computation.participantItemSubtotalsCents,
    )) {
      roomItemsByParticipant[participantId] =
        (roomItemsByParticipant[participantId] ?? 0) + itemSubtotal;
    }
  }

  // Room-global manual expenses & global additional concepts (`ticketId === null`).
  // Global concepts use ONLY net room item subtotals as base, never compounding ticket-level concepts.
  const globalManualSummary = aggregateManualExpenses(
    input.manualExpenses.filter((e) => e.ticketId === null),
  );

  const globalConceptsSummary = resolveAdditionalConceptGroup({
    concepts: input.additionalConcepts.filter((c) => c.ticketId === null),
    activeEligibleParticipantIds: activeRoomParticipantIds,
    participantItemSubtotalsCents: roomItemsByParticipant,
    itemsSubtotalCents: itemsTotalCents,
    equalDistributionScope: input.policy.equalDistributionScope,
    percentageOrder: input.policy.globalConceptPercentageOrder,
  });

  const participants = buildParticipantBalances({
    participants: input.participants,
    ticketComputations,
    globalManualExpenses: globalManualSummary,
    globalConcepts: globalConceptsSummary,
  });

  const manualExpensesTotalCents = ticketManualExpensesTotalCents + globalManualSummary.totalCents;
  const taxesTotalCents = ticketTaxesTotalCents + globalConceptsSummary.taxesTotalCents;
  const tipsTotalCents = ticketTipsTotalCents + globalConceptsSummary.tipsTotalCents;
  const othersTotalCents = ticketOthersTotalCents + globalConceptsSummary.othersTotalCents;
  const discountsTotalCents = ticketDiscountsTotalCents + globalConceptsSummary.discountsTotalCents;
  const unallocatedConceptsTotalCents =
    unallocatedTicketConceptsCents + globalConceptsSummary.unallocatedTotalCents;

  const rawRoomTotal =
    itemsTotalCents +
    manualExpensesTotalCents +
    taxesTotalCents +
    tipsTotalCents +
    othersTotalCents -
    discountsTotalCents;
  const roomGrandTotalCents = Math.max(0, rawRoomTotal);

  let sumParticipantDueCents = 0;
  let totalDiscountExcessClampedCents = 0;
  const diagnostics: RoomBalanceDiagnostic[] = [];

  for (const participant of participants) {
    sumParticipantDueCents += participant.totalDueCents;
    totalDiscountExcessClampedCents += participant.discountExcessClampedCents;

    if (participant.discountExcessClampedCents > 0) {
      diagnostics.push({
        code: "DISCOUNT_EXCEEDED_PARTICIPANT_GROSS",
        participantId: participant.participantId,
        amountCents: participant.discountExcessClampedCents,
        message: `Los descuentos asignados a "${participant.displayName}" superan su consumo bruto en ${participant.discountExcessClampedCents} céntimos.`,
      });
    }
  }

  for (const ticketSummary of ticketComputations.map((c) => c.summary)) {
    if (ticketSummary.unassignedItemsCents > 0) {
      diagnostics.push({
        code: "UNASSIGNED_ITEM_CENTS",
        ticketId: ticketSummary.ticketId,
        amountCents: ticketSummary.unassignedItemsCents,
        message: `El ticket "${ticketSummary.ticketTitle}" tiene ${ticketSummary.unassignedItemsCents} céntimos sin participantes activos elegibles para repartir sobrantes.`,
      });
    }
    if (ticketSummary.unallocatedConceptsCents > 0) {
      diagnostics.push({
        code: "UNALLOCATED_CONCEPT_CENTS",
        ticketId: ticketSummary.ticketId,
        amountCents: ticketSummary.unallocatedConceptsCents,
        message: `El ticket "${ticketSummary.ticketTitle}" tiene ${ticketSummary.unallocatedConceptsCents} céntimos en conceptos sin destinatarios elegibles según la política activa.`,
      });
    }
    if (
      ticketSummary.declaredDiscrepancyCents !== null &&
      ticketSummary.declaredDiscrepancyCents !== 0
    ) {
      diagnostics.push({
        code: "TICKET_DECLARED_TOTAL_MISMATCH",
        ticketId: ticketSummary.ticketId,
        amountCents: ticketSummary.declaredDiscrepancyCents,
        message: `El total calculado en "${ticketSummary.ticketTitle}" difiere del total declarado en ${ticketSummary.declaredDiscrepancyCents} céntimos.`,
      });
    }
  }

  if (globalConceptsSummary.unallocatedTotalCents > 0) {
    diagnostics.push({
      code: "UNALLOCATED_CONCEPT_CENTS",
      amountCents: globalConceptsSummary.unallocatedTotalCents,
      message: `Existen ${globalConceptsSummary.unallocatedTotalCents} céntimos en conceptos globales de sala sin destinatarios elegibles según la política activa.`,
    });
  }

  // Exact reconciliation check: assigned totals + unallocated remainders - clamped excesses === roomGrandTotal
  const effectiveRoomAccounted =
    sumParticipantDueCents +
    unassignedItemsTotalCents +
    unallocatedConceptsTotalCents -
    totalDiscountExcessClampedCents;

  const reconciliationDeltaCents =
    rawRoomTotal >= 0 ? roomGrandTotalCents - effectiveRoomAccounted : 0;

  return {
    roomId: input.roomId,
    currency: input.currency,
    policyApplied: input.policy,
    itemsTotalCents,
    explicitItemsTotalCents,
    leftoverItemsTotalCents,
    unassignedItemsTotalCents,
    manualExpensesTotalCents,
    taxesTotalCents,
    tipsTotalCents,
    othersTotalCents,
    discountsTotalCents,
    unallocatedConceptsTotalCents,
    roomGrandTotalCents,
    sumParticipantDueCents,
    reconciliationDeltaCents,
    tickets: ticketComputations.map((c) => c.summary),
    globalConceptBreakdowns: globalConceptsSummary.breakdowns,
    participants,
    diagnostics,
  };
}
