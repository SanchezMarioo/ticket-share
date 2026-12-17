import { resolveAdditionalConceptGroup } from "@/features/balances/services/additional-concepts";
import {
  computePercentageAmountCents,
  FinancialDomainError,
} from "@/features/balances/services/amount-calculator";
import { calculateTicketBalance } from "@/features/balances/services/ticket-balance";
import type {
  DraftConceptPreviewError,
  DraftConceptPreviewResult,
  RoomAdditionalConceptDetail,
  RoomConceptsPreviewResult,
} from "@/features/balances/types/concept-management";
import {
  DEFAULT_FINANCIAL_POLICY,
  type AdditionalConceptInput,
  type AllocatedConceptBreakdown,
  type ConceptDistributionMethod,
  type ConceptInputMode,
  type ConceptType,
  type ManualConceptAllocationInput,
} from "@/features/balances/types/financial";
import type { RoomParticipantEntity } from "@/features/participants/types/participant-policy";
import type { Cents, ProductLineItem } from "@/features/products/types/product";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

function buildParticipantEntityMap(
  roomId: string,
  participants: readonly RoomParticipantSummary[],
  extraIds: readonly string[] = [],
): Map<string, RoomParticipantEntity> {
  const map = new Map<string, RoomParticipantEntity>();
  for (const participant of participants) {
    map.set(participant.id, {
      id: participant.id,
      roomId,
      kind: participant.participantKind,
      userId: participant.userId,
      guestIdentityId: participant.guestIdentityId,
      role: participant.role,
      status: participant.status,
      displayName: participant.displayName,
      shortName: participant.shortName,
      colorToken: participant.colorToken,
      ticketParticipationScope: participant.ticketParticipationScope,
      confirmationStatus: participant.confirmationStatus,
    });
  }

  for (const id of extraIds) {
    if (!map.has(id)) {
      map.set(id, {
        id,
        roomId,
        kind: "registered",
        role: "participant",
        status: "left",
        displayName: id,
        shortName: id.slice(0, 6),
        colorToken: "teal",
        ticketParticipationScope: "all_existing_and_future",
        confirmationStatus: "pending",
      });
    }
  }
  return map;
}

function toAdditionalConceptInput(concept: RoomAdditionalConceptDetail): AdditionalConceptInput {
  return {
    id: concept.id,
    roomId: concept.roomId,
    ticketId: concept.ticketId,
    conceptType: concept.conceptType,
    label: concept.label,
    inputMode: concept.inputMode,
    percentageValue: concept.percentageValue,
    amountCents: concept.amountCents,
    distributionMethod: concept.distributionMethod,
    manualAllocations:
      concept.distributionMethod === "manual" ? concept.manualAllocations : undefined,
  };
}

function computeTicketScopeData(params: {
  roomId: string;
  ticket: TicketDetailSummary;
  participants: readonly RoomParticipantSummary[];
  ticketConcepts: readonly AdditionalConceptInput[];
}) {
  const { roomId, ticket, participants, ticketConcepts } = params;
  const extraIds = [
    ...ticket.eligibleParticipantIds,
    ...ticket.items.flatMap((item) => item.consumptions.map((cons) => cons.participantId)),
    ...ticketConcepts.flatMap((c) => c.manualAllocations?.map((m) => m.participantId) ?? []),
  ];
  const roomParticipantsById = buildParticipantEntityMap(roomId, participants, extraIds);

  const products: ProductLineItem[] = ticket.items.map((item) => ({
    id: item.id,
    ticketId: ticket.id,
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
  }));

  const consumptions = ticket.items.flatMap((item) =>
    item.consumptions.map((cons) => ({
      id: cons.id,
      ticketId: ticket.id,
      ticketItemId: cons.ticketItemId,
      participantId: cons.participantId,
      quantity: cons.quantity,
      source: cons.assignmentSource,
      status: cons.allocationStatus,
    })),
  );

  return calculateTicketBalance({
    ticketInput: {
      ticket: {
        id: ticket.id,
        roomId,
        title: ticket.title,
        merchantName: ticket.merchantName,
        status: ticket.status,
        ocrStatus: ticket.ocrStatus,
        declaredTotalCents: ticket.declaredTotalCents,
      },
      eligibleParticipants: Array.from(new Set(ticket.eligibleParticipantIds)).map(
        (participantId) => ({
          ticketId: ticket.id,
          participantId,
          isEligible: true,
          inclusionReason: "initial_scope",
        }),
      ),
      products,
      consumptions,
    },
    roomParticipantsById,
    ticketManualExpenses: [],
    ticketConcepts,
    policy: DEFAULT_FINANCIAL_POLICY,
  });
}

/**
 * Computes exact per-concept distributions across both ticket-scoped and room-global concepts
 * using the pure financial engine (`equalDistributionScope = 'all_eligible_active'` and
 * `globalConceptPercentageOrder = 'discount_then_tip'`).
 */
export function calculateRoomConceptsPreview(params: {
  roomId: string;
  participants: readonly RoomParticipantSummary[];
  tickets: readonly TicketDetailSummary[];
  concepts: readonly RoomAdditionalConceptDetail[];
}): RoomConceptsPreviewResult {
  const { roomId, participants, tickets, concepts } = params;
  const activeParticipantIds = participants.filter((p) => p.status === "active").map((p) => p.id);

  const ticketItemsSubtotalsById: Record<string, Cents> = {};
  const roomItemsByParticipant: Record<string, Cents> = {};
  const breakdownsByConceptId: Record<string, AllocatedConceptBreakdown> = {};
  const perParticipantTotalDeltaCents: Record<string, Cents> = {};

  let roomItemsTotalCents = 0;

  for (const ticket of tickets) {
    const ticketConcepts = concepts
      .filter((c) => c.ticketId === ticket.id)
      .map(toAdditionalConceptInput);

    const computation = computeTicketScopeData({
      roomId,
      ticket,
      participants,
      ticketConcepts,
    });

    ticketItemsSubtotalsById[ticket.id] = computation.summary.itemsSubtotalCents;
    roomItemsTotalCents += computation.summary.itemsSubtotalCents;

    for (const [participantId, itemSubtotal] of Object.entries(
      computation.participantItemSubtotalsCents,
    )) {
      roomItemsByParticipant[participantId] =
        (roomItemsByParticipant[participantId] ?? 0) + itemSubtotal;
    }

    for (const breakdown of computation.summary.conceptBreakdowns) {
      breakdownsByConceptId[breakdown.conceptId] = breakdown;
      for (const [participantId, share] of Object.entries(breakdown.perParticipant)) {
        const signed =
          breakdown.conceptType === "discount" ? -share.allocatedCents : share.allocatedCents;
        perParticipantTotalDeltaCents[participantId] =
          (perParticipantTotalDeltaCents[participantId] ?? 0) + signed;
      }
    }
  }

  const globalConcepts = concepts.filter((c) => c.ticketId === null).map(toAdditionalConceptInput);
  const globalResolution = resolveAdditionalConceptGroup({
    concepts: globalConcepts,
    activeEligibleParticipantIds: activeParticipantIds,
    participantItemSubtotalsCents: roomItemsByParticipant,
    itemsSubtotalCents: roomItemsTotalCents,
    equalDistributionScope: DEFAULT_FINANCIAL_POLICY.equalDistributionScope,
    percentageOrder: DEFAULT_FINANCIAL_POLICY.globalConceptPercentageOrder,
  });

  for (const breakdown of globalResolution.breakdowns) {
    breakdownsByConceptId[breakdown.conceptId] = breakdown;
    for (const [participantId, share] of Object.entries(breakdown.perParticipant)) {
      const signed =
        breakdown.conceptType === "discount" ? -share.allocatedCents : share.allocatedCents;
      perParticipantTotalDeltaCents[participantId] =
        (perParticipantTotalDeltaCents[participantId] ?? 0) + signed;
    }
  }

  const globalSurchargeBaseCents = Math.max(
    0,
    roomItemsTotalCents - globalResolution.discountsTotalCents,
  );
  const globalNetDeltaCents =
    globalResolution.taxesTotalCents +
    globalResolution.tipsTotalCents +
    globalResolution.othersTotalCents -
    globalResolution.discountsTotalCents;

  return {
    roomItemsTotalCents,
    globalDiscountsTotalCents: globalResolution.discountsTotalCents,
    globalSurchargeBaseCents,
    globalTaxesTotalCents: globalResolution.taxesTotalCents,
    globalTipsTotalCents: globalResolution.tipsTotalCents,
    globalOthersTotalCents: globalResolution.othersTotalCents,
    globalNetDeltaCents,
    ticketItemsSubtotalsById,
    breakdownsByConceptId,
    perParticipantTotalDeltaCents,
  };
}

/**
 * Computes a live preview of a concept draft (including percentage base after global discounts and
 * exact Hamilton per-participant breakdown) inside the Host creation/edit dialog.
 */
export function previewDraftConceptDistribution(params: {
  roomId: string;
  draftConceptId: string | null;
  ticketId: string | null;
  conceptType: ConceptType;
  label: string;
  inputMode: ConceptInputMode;
  percentageValue: number | null;
  amountCents: number;
  distributionMethod: ConceptDistributionMethod;
  manualAllocations: readonly ManualConceptAllocationInput[];
  participants: readonly RoomParticipantSummary[];
  tickets: readonly TicketDetailSummary[];
  existingConcepts: readonly RoomAdditionalConceptDetail[];
}): DraftConceptPreviewResult | DraftConceptPreviewError {
  const {
    roomId,
    draftConceptId,
    ticketId,
    conceptType,
    label,
    inputMode,
    percentageValue,
    amountCents,
    distributionMethod,
    manualAllocations,
    participants,
    tickets,
    existingConcepts,
  } = params;

  const tempId = draftConceptId ?? "__draft_concept__";
  const draftInput: AdditionalConceptInput = {
    id: tempId,
    roomId,
    ticketId,
    conceptType,
    label: label.trim() || "Concepto",
    inputMode,
    percentageValue,
    amountCents,
    distributionMethod,
    manualAllocations: distributionMethod === "manual" ? [...manualAllocations] : undefined,
  };

  if (ticketId !== null) {
    const targetTicket = tickets.find((t) => t.id === ticketId);
    if (!targetTicket) {
      return {
        ok: false,
        percentageBaseCents: 0,
        resolvedAmountCents: 0,
        error: "El ticket seleccionado no está disponible.",
      };
    }

    const scopeConcepts = [
      ...existingConcepts
        .filter((c) => c.ticketId === ticketId && c.id !== tempId)
        .map(toAdditionalConceptInput),
      draftInput,
    ];
    const itemsSubtotal = targetTicket.itemsSubtotalCents;
    const expectedAmount =
      inputMode === "percentage" && percentageValue !== null
        ? computePercentageAmountCents(itemsSubtotal, percentageValue)
        : amountCents;

    try {
      const result = computeTicketScopeData({
        roomId,
        ticket: targetTicket,
        participants,
        ticketConcepts: scopeConcepts,
      });
      const breakdown = result.summary.conceptBreakdowns.find((b) => b.conceptId === tempId);
      if (!breakdown) {
        return {
          ok: false,
          percentageBaseCents: itemsSubtotal,
          resolvedAmountCents: expectedAmount,
          error: "No se pudo calcular el reparto del concepto.",
        };
      }
      return {
        ok: true,
        percentageBaseCents: itemsSubtotal,
        resolvedAmountCents: breakdown.resolvedAmountCents,
        unallocatedCents: breakdown.unallocatedCents,
        breakdown,
      };
    } catch (error) {
      return {
        ok: false,
        percentageBaseCents: itemsSubtotal,
        resolvedAmountCents: expectedAmount,
        error:
          error instanceof FinancialDomainError
            ? error.message
            : "Revisa los valores de reparto del concepto.",
      };
    }
  }

  // Room-global scope with `discount_then_tip`
  const activeParticipantIds = participants.filter((p) => p.status === "active").map((p) => p.id);
  const roomItemsByParticipant: Record<string, Cents> = {};
  let roomItemsTotalCents = 0;

  for (const ticket of tickets) {
    const computation = computeTicketScopeData({
      roomId,
      ticket,
      participants,
      ticketConcepts: [],
    });
    roomItemsTotalCents += computation.summary.itemsSubtotalCents;
    for (const [participantId, sub] of Object.entries(computation.participantItemSubtotalsCents)) {
      roomItemsByParticipant[participantId] = (roomItemsByParticipant[participantId] ?? 0) + sub;
    }
  }

  const otherGlobalConcepts = existingConcepts
    .filter((c) => c.ticketId === null && c.id !== tempId)
    .map(toAdditionalConceptInput);

  const globalDiscountsExceptDraft = resolveAdditionalConceptGroup({
    concepts: otherGlobalConcepts.filter((c) => c.conceptType === "discount"),
    activeEligibleParticipantIds: activeParticipantIds,
    participantItemSubtotalsCents: roomItemsByParticipant,
    itemsSubtotalCents: roomItemsTotalCents,
    equalDistributionScope: DEFAULT_FINANCIAL_POLICY.equalDistributionScope,
    percentageOrder: DEFAULT_FINANCIAL_POLICY.globalConceptPercentageOrder,
  }).discountsTotalCents;

  const percentageBaseCents =
    conceptType === "discount"
      ? roomItemsTotalCents
      : Math.max(0, roomItemsTotalCents - globalDiscountsExceptDraft);

  const expectedAmount =
    inputMode === "percentage" && percentageValue !== null
      ? computePercentageAmountCents(percentageBaseCents, percentageValue)
      : amountCents;

  try {
    const groupRes = resolveAdditionalConceptGroup({
      concepts: [...otherGlobalConcepts, draftInput],
      activeEligibleParticipantIds: activeParticipantIds,
      participantItemSubtotalsCents: roomItemsByParticipant,
      itemsSubtotalCents: roomItemsTotalCents,
      equalDistributionScope: DEFAULT_FINANCIAL_POLICY.equalDistributionScope,
      percentageOrder: DEFAULT_FINANCIAL_POLICY.globalConceptPercentageOrder,
    });
    const breakdown = groupRes.breakdowns.find((b) => b.conceptId === tempId);
    if (!breakdown) {
      return {
        ok: false,
        percentageBaseCents,
        resolvedAmountCents: expectedAmount,
        error: "No se pudo calcular el reparto del concepto.",
      };
    }
    return {
      ok: true,
      percentageBaseCents,
      resolvedAmountCents: breakdown.resolvedAmountCents,
      unallocatedCents: breakdown.unallocatedCents,
      breakdown,
    };
  } catch (error) {
    return {
      ok: false,
      percentageBaseCents,
      resolvedAmountCents: expectedAmount,
      error:
        error instanceof FinancialDomainError
          ? error.message
          : "Revisa los valores de reparto del concepto.",
    };
  }
}
