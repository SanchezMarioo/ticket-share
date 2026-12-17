import { calculateRoomBalance } from "@/features/balances/services/room-balance";
import {
  DEFAULT_FINANCIAL_POLICY,
  type AdditionalConceptInput,
  type ManualExpenseInput,
  type ParticipantBalanceSummary,
  type RoomBalanceResult,
  type TicketBalanceResult,
  type TicketCalculationInput,
} from "@/features/balances/types/financial";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import type { RoomParticipantEntity } from "@/features/participants/types/participant-policy";
import type { Cents, ProductLineItem } from "@/features/products/types/product";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

export interface ParticipantConceptShareLine {
  conceptId: string;
  label: string;
  conceptType: "tax" | "discount" | "tip" | "other";
  isVatConcept: boolean;
  distributionMethod: "proportional" | "equal" | "manual";
  amountCents: Cents;
}

export interface TicketProvisionalMeta {
  ticketId: string;
  title: string;
  merchantName: string | null;
  status: TicketDetailSummary["status"];
  pricesIncludeVat: boolean;
  hasPhoto: boolean;
  itemsCount: number;
  vatTotalCents: Cents;
  additionalTaxesTotalCents: Cents;
}

export interface ProvisionalRoomBalanceData {
  roomId: string;
  currency: string;
  balance: RoomBalanceResult;
  publishedTicketsCount: number;
  hiddenDraftTicketsCount: number;
  activeParticipantsCount: number;
  additionalConceptsNetTotalCents: Cents;
  ticketMetaById: Readonly<Record<string, TicketProvisionalMeta>>;
  globalConceptMetaById: Readonly<Record<string, RoomAdditionalConceptDetail>>;
  /** Maps `${ticketId}:${participantId}` -> itemized concept lines on that ticket for that participant. */
  ticketConceptLinesByTicketAndParticipant: Readonly<
    Record<string, readonly ParticipantConceptShareLine[]>
  >;
  /** Maps participantId -> itemized global concept lines (`ticketId === null`) for that participant. */
  globalConceptLinesByParticipant: Readonly<Record<string, readonly ParticipantConceptShareLine[]>>;
  /** Visible participant summaries sorted by active/current first, preserving deterministic order. */
  visibleParticipants: readonly ParticipantBalanceSummary[];
}

function isTicketVatConcept(
  ticket: TicketDetailSummary | undefined,
  concept: Pick<RoomAdditionalConceptDetail, "conceptType" | "label" | "inputMode">,
): boolean {
  if (!ticket || ticket.pricesIncludeVat || concept.conceptType !== "tax") {
    return false;
  }
  return /^iva\b/i.test(concept.label.trim()) || concept.inputMode === "percentage";
}

function mapRoomParticipantsToEntities(
  roomId: string,
  participants: readonly RoomParticipantSummary[],
): RoomParticipantEntity[] {
  return participants.map((participant) => ({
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
  }));
}

function mapPublishedTicketsToInputs(
  publishedTickets: readonly TicketDetailSummary[],
): TicketCalculationInput[] {
  return publishedTickets.map((ticket) => {
    const eligibleSet = new Set<string>([
      ...ticket.eligibleParticipantIds,
      ...ticket.items.flatMap((item) => item.consumptions.map((cons) => cons.participantId)),
    ]);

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

    return {
      ticket: {
        id: ticket.id,
        roomId: ticket.roomId,
        title: ticket.title,
        merchantName: ticket.merchantName,
        status: ticket.status,
        ocrStatus: ticket.ocrStatus,
        declaredTotalCents: ticket.declaredTotalCents,
      },
      eligibleParticipants: Array.from(eligibleSet).map((participantId) => ({
        ticketId: ticket.id,
        participantId,
        isEligible: true,
        inclusionReason: "initial_scope",
      })),
      products,
      consumptions,
    };
  });
}

/**
 * Computes the complete provisional room balance by delegating all financial math to
 * `calculateRoomBalance` with strict closed policies (`all_eligible_active` and `discount_then_tip`).
 * Only published tickets (`active`, `ready`, `locked`) enter the shared provisional balance so
 * host and participants/guests always observe identical, authorized numbers.
 */
export function computeProvisionalRoomBalance(params: {
  roomId: string;
  currency: string;
  participants: readonly RoomParticipantSummary[];
  tickets: readonly TicketDetailSummary[];
  additionalConcepts: readonly RoomAdditionalConceptDetail[];
  manualExpenses?: readonly ManualExpenseInput[];
  currentParticipantId?: string;
}): ProvisionalRoomBalanceData {
  const {
    roomId,
    currency,
    participants,
    tickets,
    additionalConcepts,
    manualExpenses = [],
    currentParticipantId,
  } = params;

  const publishedTickets = tickets.filter(
    (ticket) =>
      ticket.status === "active" || ticket.status === "ready" || ticket.status === "locked",
  );
  const publishedTicketIds = new Set(publishedTickets.map((t) => t.id));
  const publishedTicketMap = new Map(publishedTickets.map((t) => [t.id, t]));
  const hiddenDraftTicketsCount = tickets.length - publishedTickets.length;

  const scopedConcepts: AdditionalConceptInput[] = additionalConcepts
    .filter((concept) => concept.ticketId === null || publishedTicketIds.has(concept.ticketId))
    .map((concept) => ({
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
    }));

  const conceptMetaById = new Map(additionalConcepts.map((c) => [c.id, c]));

  const balance = calculateRoomBalance({
    roomId,
    currency,
    participants: mapRoomParticipantsToEntities(roomId, participants),
    tickets: mapPublishedTicketsToInputs(publishedTickets),
    manualExpenses,
    additionalConcepts: scopedConcepts,
    policy: DEFAULT_FINANCIAL_POLICY,
  });

  const ticketMetaById: Record<string, TicketProvisionalMeta> = {};
  const ticketConceptLinesByTicketAndParticipant: Record<string, ParticipantConceptShareLine[]> =
    {};

  for (const ticketBalance of balance.tickets) {
    const rawTicket = publishedTicketMap.get(ticketBalance.ticketId);
    if (!rawTicket) continue;

    let vatTotalCents = 0;
    let additionalTaxesTotalCents = 0;

    for (const conceptBreakdown of ticketBalance.conceptBreakdowns) {
      const meta = conceptMetaById.get(conceptBreakdown.conceptId);
      const isVat = meta ? isTicketVatConcept(rawTicket, meta) : false;

      if (conceptBreakdown.conceptType === "tax") {
        if (isVat) {
          vatTotalCents += conceptBreakdown.resolvedAmountCents;
        } else {
          additionalTaxesTotalCents += conceptBreakdown.resolvedAmountCents;
        }
      }

      for (const [participantId, share] of Object.entries(conceptBreakdown.perParticipant)) {
        const key = `${ticketBalance.ticketId}:${participantId}`;
        const list = ticketConceptLinesByTicketAndParticipant[key] ?? [];
        list.push({
          conceptId: conceptBreakdown.conceptId,
          label: conceptBreakdown.label,
          conceptType: conceptBreakdown.conceptType,
          isVatConcept: isVat,
          distributionMethod: conceptBreakdown.distributionMethod,
          amountCents: share.allocatedCents,
        });
        ticketConceptLinesByTicketAndParticipant[key] = list;
      }
    }

    ticketMetaById[ticketBalance.ticketId] = {
      ticketId: ticketBalance.ticketId,
      title: rawTicket.title,
      merchantName: rawTicket.merchantName,
      status: rawTicket.status,
      pricesIncludeVat: rawTicket.pricesIncludeVat,
      hasPhoto: rawTicket.hasPhoto,
      itemsCount: rawTicket.items.length,
      vatTotalCents,
      additionalTaxesTotalCents,
    };
  }

  const globalConceptMetaById: Record<string, RoomAdditionalConceptDetail> = {};
  const globalConceptLinesByParticipant: Record<string, ParticipantConceptShareLine[]> = {};

  for (const conceptBreakdown of balance.globalConceptBreakdowns) {
    const meta = conceptMetaById.get(conceptBreakdown.conceptId);
    if (meta) {
      globalConceptMetaById[conceptBreakdown.conceptId] = meta;
    }

    for (const [participantId, share] of Object.entries(conceptBreakdown.perParticipant)) {
      const list = globalConceptLinesByParticipant[participantId] ?? [];
      list.push({
        conceptId: conceptBreakdown.conceptId,
        label: conceptBreakdown.label,
        conceptType: conceptBreakdown.conceptType,
        isVatConcept: false,
        distributionMethod: conceptBreakdown.distributionMethod,
        amountCents: share.allocatedCents,
      });
      globalConceptLinesByParticipant[participantId] = list;
    }
  }

  const visibleParticipants = balance.participants
    .filter((summary) => {
      if (summary.status === "active") return true;
      return (
        summary.totalDueCents > 0 ||
        summary.itemsTotalCents > 0 ||
        summary.discountsCents > 0 ||
        summary.manualExpensesCents > 0
      );
    })
    .sort((a, b) => {
      if (currentParticipantId) {
        if (a.participantId === currentParticipantId) return -1;
        if (b.participantId === currentParticipantId) return 1;
      }
      if (a.status === "active" && b.status !== "active") return -1;
      if (a.status !== "active" && b.status === "active") return 1;
      return 0;
    });

  const additionalConceptsNetTotalCents =
    balance.taxesTotalCents +
    balance.tipsTotalCents +
    balance.othersTotalCents +
    balance.manualExpensesTotalCents -
    balance.discountsTotalCents;

  return {
    roomId,
    currency,
    balance,
    publishedTicketsCount: publishedTickets.length,
    hiddenDraftTicketsCount,
    activeParticipantsCount: participants.filter((p) => p.status === "active").length,
    additionalConceptsNetTotalCents,
    ticketMetaById,
    globalConceptMetaById,
    ticketConceptLinesByTicketAndParticipant,
    globalConceptLinesByParticipant,
    visibleParticipants,
  };
}

/**
 * Computes participant-level rows for a single ticket breakdown view, separating VAT from other taxes
 * directly from `TicketBalanceResult`.
 */
export function buildTicketParticipantBreakdownRows(params: {
  ticketBalance: TicketBalanceResult;
  conceptLinesByTicketAndParticipant: Readonly<
    Record<string, readonly ParticipantConceptShareLine[]>
  >;
  participants: readonly RoomParticipantSummary[];
}): Array<{
  participantId: string;
  itemsCents: Cents;
  vatCents: Cents;
  additionalTaxesCents: Cents;
  discountsCents: Cents;
  tipsCents: Cents;
  othersCents: Cents;
  manualExpensesCents: Cents;
  totalCents: Cents;
}> {
  const { ticketBalance, conceptLinesByTicketAndParticipant, participants } = params;
  const participantMap = new Map(participants.map((p) => [p.id, p]));

  const itemsByParticipant: Record<string, Cents> = {};
  for (const prod of ticketBalance.productBreakdowns) {
    for (const [pid, charge] of Object.entries(prod.participantCharges)) {
      itemsByParticipant[pid] = (itemsByParticipant[pid] ?? 0) + charge.totalCents;
    }
  }

  const candidateIds = new Set<string>([
    ...Object.keys(itemsByParticipant),
    ...Object.keys(ticketBalance.perParticipantTotalsCents),
  ]);

  const rows: Array<{
    participantId: string;
    itemsCents: Cents;
    vatCents: Cents;
    additionalTaxesCents: Cents;
    discountsCents: Cents;
    tipsCents: Cents;
    othersCents: Cents;
    manualExpensesCents: Cents;
    totalCents: Cents;
  }> = [];

  for (const participantId of candidateIds) {
    const lines =
      conceptLinesByTicketAndParticipant[`${ticketBalance.ticketId}:${participantId}`] ?? [];

    let vatCents = 0;
    let additionalTaxesCents = 0;
    let discountsCents = 0;
    let tipsCents = 0;
    let othersCents = 0;

    for (const line of lines) {
      if (line.conceptType === "tax") {
        if (line.isVatConcept) vatCents += line.amountCents;
        else additionalTaxesCents += line.amountCents;
      } else if (line.conceptType === "discount") {
        discountsCents += line.amountCents;
      } else if (line.conceptType === "tip") {
        tipsCents += line.amountCents;
      } else {
        othersCents += line.amountCents;
      }
    }

    const itemsCents = itemsByParticipant[participantId] ?? 0;
    const totalCents = ticketBalance.perParticipantTotalsCents[participantId] ?? 0;
    const manualExpensesCents = Math.max(
      0,
      totalCents -
        itemsCents -
        vatCents -
        additionalTaxesCents -
        tipsCents -
        othersCents +
        discountsCents,
    );

    const isActive = participantMap.get(participantId)?.status === "active";
    if (isActive || itemsCents > 0 || totalCents > 0 || discountsCents > 0) {
      rows.push({
        participantId,
        itemsCents,
        vatCents,
        additionalTaxesCents,
        discountsCents,
        tipsCents,
        othersCents,
        manualExpensesCents,
        totalCents,
      });
    }
  }

  return rows.sort((a, b) => b.totalCents - a.totalCents);
}
