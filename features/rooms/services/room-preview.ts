import type {
  DemoParticipant,
  DemoProduct,
  DemoRoom,
  DemoTicket,
} from "@/features/rooms/types/demo-room";

/**
 * Formats integer cents as Spanish Euro currency (e.g., 1580 -> "15,80 €").
 */
export function formatCents(cents: number): string {
  const euros = cents / 100;
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(euros);
}

/**
 * Formats fractional or integer quantities clearly (e.g., 1.5 -> "1,5").
 */
export function formatQuantity(quantity: number): string {
  return Number.isInteger(quantity)
    ? String(quantity)
    : quantity.toLocaleString("es-ES", { maximumFractionDigits: 2 });
}

export interface ProductAllocationSummary {
  totalUnits: number;
  assignedUnits: number;
  pendingUnits: number;
  excessUnits: number;
  lineTotalCents: number;
  assignedCents: number;
  pendingCents: number;
}

export function summarizeProductAllocation(product: DemoProduct): ProductAllocationSummary {
  const assignedUnits = Object.values(product.consumptions).reduce(
    (sum, value) => sum + Math.max(0, value),
    0,
  );
  const roundedAssigned = Math.round(assignedUnits * 100) / 100;
  const rawRemaining = Math.round((product.quantity - roundedAssigned) * 100) / 100;

  const pendingUnits = Math.max(0, rawRemaining);
  const excessUnits = Math.max(0, -rawRemaining);
  const lineTotalCents = Math.round(product.quantity * product.unitPriceCents);
  const assignedCents = Math.round(
    Math.min(roundedAssigned, product.quantity) * product.unitPriceCents,
  );
  const pendingCents = Math.max(0, lineTotalCents - assignedCents);

  return {
    totalUnits: product.quantity,
    assignedUnits: roundedAssigned,
    pendingUnits,
    excessUnits,
    lineTotalCents,
    assignedCents,
    pendingCents,
  };
}

export interface TicketSummary {
  itemsSubtotalCents: number;
  taxCents: number;
  discountCents: number;
  tipCents: number;
  ticketGrandTotalCents: number;
  totalUnits: number;
  assignedUnits: number;
  pendingUnits: number;
  progressPercent: number;
}

export function summarizeTicket(ticket: DemoTicket): TicketSummary {
  let itemsSubtotalCents = 0;
  let totalUnits = 0;
  let assignedUnits = 0;
  let pendingUnits = 0;

  for (const product of ticket.products) {
    const productSummary = summarizeProductAllocation(product);
    itemsSubtotalCents += productSummary.lineTotalCents;
    totalUnits += productSummary.totalUnits;
    assignedUnits += Math.min(productSummary.assignedUnits, productSummary.totalUnits);
    pendingUnits += productSummary.pendingUnits;
  }

  const ticketGrandTotalCents = Math.max(
    0,
    itemsSubtotalCents + ticket.taxCents + ticket.tipCents - ticket.discountCents,
  );

  const progressPercent =
    totalUnits > 0 ? Math.min(100, Math.round((assignedUnits / totalUnits) * 100)) : 100;

  return {
    itemsSubtotalCents,
    taxCents: ticket.taxCents,
    discountCents: ticket.discountCents,
    tipCents: ticket.tipCents,
    ticketGrandTotalCents,
    totalUnits: Math.round(totalUnits * 100) / 100,
    assignedUnits: Math.round(assignedUnits * 100) / 100,
    pendingUnits: Math.round(pendingUnits * 100) / 100,
    progressPercent,
  };
}

export interface RoomSummary {
  ticketsCount: number;
  totalUnits: number;
  assignedUnits: number;
  pendingUnits: number;
  progressPercent: number;
  roomGrandTotalCents: number;
  finishedParticipantsCount: number;
}

export function summarizeRoom(room: DemoRoom): RoomSummary {
  let totalUnits = 0;
  let assignedUnits = 0;
  let pendingUnits = 0;
  let roomGrandTotalCents = 0;

  for (const ticket of room.tickets) {
    const tSummary = summarizeTicket(ticket);
    totalUnits += tSummary.totalUnits;
    assignedUnits += tSummary.assignedUnits;
    pendingUnits += tSummary.pendingUnits;
    roomGrandTotalCents += tSummary.ticketGrandTotalCents;
  }

  const progressPercent =
    totalUnits > 0 ? Math.min(100, Math.round((assignedUnits / totalUnits) * 100)) : 100;

  const finishedParticipantsCount = room.participants.filter((p) => p.isFinished).length;

  return {
    ticketsCount: room.tickets.length,
    totalUnits: Math.round(totalUnits * 100) / 100,
    assignedUnits: Math.round(assignedUnits * 100) / 100,
    pendingUnits: Math.round(pendingUnits * 100) / 100,
    progressPercent,
    roomGrandTotalCents,
    finishedParticipantsCount,
  };
}

export interface ProductBreakdownItem {
  productId: string;
  productName: string;
  quantityConsumed: number;
  unitPriceCents: number;
  subtotalCents: number;
}

export interface TicketBalanceBreakdown {
  ticketId: string;
  ticketTitle: string;
  merchant: string;
  itemsCents: number;
  taxCents: number;
  discountCents: number;
  tipCents: number;
  centAdjustmentCents: number;
  totalCents: number;
  products: ProductBreakdownItem[];
}

export interface ParticipantBalanceSummary {
  participant: DemoParticipant;
  itemsCents: number;
  taxCents: number;
  discountCents: number;
  tipCents: number;
  centAdjustmentCents: number;
  totalCents: number;
  ticketBreakdown: TicketBalanceBreakdown[];
}

export interface RoomBalancePreview {
  roomTotalCents: number;
  assignedItemsSubtotalCents: number;
  unassignedItemsCents: number;
  totalTaxesCents: number;
  totalDiscountsCents: number;
  totalTipsCents: number;
  totalCentAdjustmentsCents: number;
  participants: ParticipantBalanceSummary[];
}

/**
 * Distributes an integer cent amount proportionally across participant weights,
 * returning exact integer cents per key and the cent rounding deltas applied.
 * Note: This is a UI preview helper for Phase 2 simulated views, not final financial logic.
 */
function distributeProportionalCents(
  totalCents: number,
  weights: Array<{ id: string; weight: number }>,
): Record<string, { allocated: number; roundingDelta: number }> {
  const result: Record<string, { allocated: number; roundingDelta: number }> = {};
  for (const w of weights) {
    result[w.id] = { allocated: 0, roundingDelta: 0 };
  }

  if (totalCents === 0 || weights.length === 0) {
    return result;
  }

  const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w.weight), 0);
  if (totalWeight <= 0) {
    return result;
  }

  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = Math.abs(totalCents);

  const shares = weights.map((w) => {
    const exact = (absTotal * Math.max(0, w.weight)) / totalWeight;
    const base = Math.floor(exact);
    return {
      id: w.id,
      base,
      remainder: exact - base,
      exact,
    };
  });

  const baseSum = shares.reduce((acc, s) => acc + s.base, 0);
  const leftover = absTotal - baseSum;

  const sortedByRemainder = [...shares].sort((a, b) => b.remainder - a.remainder);

  for (const item of shares) {
    const entry = result[item.id];
    if (entry) {
      entry.allocated = item.base * sign;
    }
  }

  for (let i = 0; i < leftover && i < sortedByRemainder.length; i += 1) {
    const target = sortedByRemainder[i];
    if (!target) continue;
    const entry = result[target.id];
    if (entry) {
      entry.allocated += sign;
      entry.roundingDelta += sign;
    }
  }

  return result;
}

/**
 * Computes a complete preview balance for a simulated room across tickets,
 * products, taxes, discounts, tips, and explicit cent adjustments.
 */
export function computeRoomBalancePreview(room: DemoRoom): RoomBalancePreview {
  const participantMap = new Map<string, ParticipantBalanceSummary>();

  for (const participant of room.participants) {
    participantMap.set(participant.id, {
      participant,
      itemsCents: 0,
      taxCents: 0,
      discountCents: 0,
      tipCents: 0,
      centAdjustmentCents: 0,
      totalCents: 0,
      ticketBreakdown: [],
    });
  }

  let roomTotalCents = 0;
  let assignedItemsSubtotalCents = 0;
  let unassignedItemsCents = 0;
  let totalTaxesCents = 0;
  let totalDiscountsCents = 0;
  let totalTipsCents = 0;
  let totalCentAdjustmentsCents = 0;

  for (const ticket of room.tickets) {
    const ticketSummary = summarizeTicket(ticket);
    roomTotalCents += ticketSummary.ticketGrandTotalCents;
    totalTaxesCents += ticket.taxCents;
    totalDiscountsCents += ticket.discountCents;
    totalTipsCents += ticket.tipCents;

    const perParticipantTicketItems = new Map<string, ProductBreakdownItem[]>();
    const perParticipantItemCents = new Map<string, number>();
    for (const p of room.participants) {
      perParticipantTicketItems.set(p.id, []);
      perParticipantItemCents.set(p.id, 0);
    }

    let ticketAssignedCents = 0;
    let ticketItemsTotalCents = 0;

    for (const product of ticket.products) {
      const lineTotal = Math.round(product.quantity * product.unitPriceCents);
      ticketItemsTotalCents += lineTotal;

      const productEntries = room.participants
        .map((p) => ({
          id: p.id,
          qty: Math.max(0, product.consumptions[p.id] ?? 0),
        }))
        .filter((e) => e.qty > 0);

      for (const entry of productEntries) {
        const subtotal = Math.round(entry.qty * product.unitPriceCents);
        ticketAssignedCents += subtotal;
        perParticipantItemCents.set(
          entry.id,
          (perParticipantItemCents.get(entry.id) ?? 0) + subtotal,
        );
        perParticipantTicketItems.get(entry.id)?.push({
          productId: product.id,
          productName: product.name,
          quantityConsumed: entry.qty,
          unitPriceCents: product.unitPriceCents,
          subtotalCents: subtotal,
        });
      }
    }

    assignedItemsSubtotalCents += ticketAssignedCents;
    unassignedItemsCents += Math.max(0, ticketItemsTotalCents - ticketAssignedCents);

    const weights = room.participants.map((p) => ({
      id: p.id,
      weight: perParticipantItemCents.get(p.id) ?? 0,
    }));

    const taxSplit = distributeProportionalCents(ticket.taxCents, weights);
    const discountSplit = distributeProportionalCents(ticket.discountCents, weights);
    const tipSplit = distributeProportionalCents(ticket.tipCents, weights);

    for (const participant of room.participants) {
      const summary = participantMap.get(participant.id);
      if (!summary) continue;

      const itemsCents = perParticipantItemCents.get(participant.id) ?? 0;
      const taxInfo = taxSplit[participant.id] ?? { allocated: 0, roundingDelta: 0 };
      const discountInfo = discountSplit[participant.id] ?? { allocated: 0, roundingDelta: 0 };
      const tipInfo = tipSplit[participant.id] ?? { allocated: 0, roundingDelta: 0 };

      const taxBase = taxInfo.allocated - taxInfo.roundingDelta;
      const discountBase = discountInfo.allocated - discountInfo.roundingDelta;
      const tipBase = tipInfo.allocated - tipInfo.roundingDelta;
      const centAdjustmentCents =
        taxInfo.roundingDelta + tipInfo.roundingDelta - discountInfo.roundingDelta;

      const totalForTicket =
        itemsCents + taxInfo.allocated + tipInfo.allocated - discountInfo.allocated;

      if (itemsCents > 0 || totalForTicket > 0) {
        summary.itemsCents += itemsCents;
        summary.taxCents += taxBase;
        summary.discountCents += discountBase;
        summary.tipCents += tipBase;
        summary.centAdjustmentCents += centAdjustmentCents;
        summary.totalCents += totalForTicket;

        totalCentAdjustmentsCents += Math.abs(centAdjustmentCents);

        summary.ticketBreakdown.push({
          ticketId: ticket.id,
          ticketTitle: ticket.title,
          merchant: ticket.merchant,
          itemsCents,
          taxCents: taxBase,
          discountCents: discountBase,
          tipCents: tipBase,
          centAdjustmentCents,
          totalCents: totalForTicket,
          products: perParticipantTicketItems.get(participant.id) ?? [],
        });
      }
    }
  }

  return {
    roomTotalCents,
    assignedItemsSubtotalCents,
    unassignedItemsCents,
    totalTaxesCents,
    totalDiscountsCents,
    totalTipsCents,
    totalCentAdjustmentsCents,
    participants: Array.from(participantMap.values()),
  };
}
