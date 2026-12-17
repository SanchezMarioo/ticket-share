import type {
  ParticipantBalanceSnapshotRow,
  RoomBalanceSnapshotRow,
} from "@/features/balances/schemas/snapshot.schema";
import type {
  FinalizedParticipantSnapshot,
  FinalizedRoomBalanceData,
} from "@/features/balances/types/snapshot";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";

interface ParticipantSnapshotMeta {
  participantKind: RoomParticipantSummary["participantKind"];
  participantRole: RoomParticipantSummary["role"];
  participantStatus: RoomParticipantSummary["status"];
}

/**
 * Maps persisted immutable snapshot rows (`room_balance_snapshots` + `participant_balance_snapshots`)
 * directly into display-ready historical structures without recalculating from mutable live tables.
 */
export function buildFinalizedRoomBalanceData(params: {
  snapshot: RoomBalanceSnapshotRow;
  participantRows: readonly (ParticipantBalanceSnapshotRow & Partial<ParticipantSnapshotMeta>)[];
  roomParticipants?: readonly RoomParticipantSummary[];
  currentParticipantId?: string;
}): FinalizedRoomBalanceData {
  const { snapshot, participantRows, roomParticipants = [], currentParticipantId } = params;
  const participantMap = new Map(roomParticipants.map((p) => [p.id, p]));

  const participants: FinalizedParticipantSnapshot[] = participantRows.map((row) => {
    const liveMeta = participantMap.get(row.participant_id);
    const kind = row.participantKind ?? liveMeta?.participantKind ?? "registered";
    const role = row.participantRole ?? liveMeta?.role ?? "participant";
    const status = row.participantStatus ?? liveMeta?.status ?? "active";

    return {
      id: row.id,
      participantId: row.participant_id,
      displayName: row.participant_name_snapshot,
      colorToken: row.participant_color_snapshot,
      participantKind: kind,
      participantRole: role,
      participantStatus: status,
      explicitItemsCents: row.explicit_items_cents,
      leftoverItemsCents: row.leftover_items_cents,
      manualExpensesCents: row.manual_expenses_cents,
      taxesCents: row.taxes_cents,
      tipsCents: row.tips_cents,
      othersCents: row.others_cents,
      discountsCents: row.discounts_cents,
      centAdjustmentCents: row.cent_adjustment_cents,
      totalDueCents: row.total_due_cents,
      itemLines: row.breakdown_payload.items.map((item) => ({
        itemId: item.item_id,
        ticketId: item.ticket_id,
        ticketTitle: item.ticket_title,
        itemName: item.item_name,
        itemQuantity: item.item_quantity,
        itemTotalPriceCents: item.item_total_price_cents,
        explicitQuantity: item.explicit_quantity,
        explicitCents: item.explicit_cents,
        leftoverCents: item.leftover_cents,
        totalCents: item.total_cents,
      })),
      conceptLines: row.breakdown_payload.concepts.map((concept) => ({
        conceptId: concept.concept_id,
        ticketId: concept.ticket_id,
        label: concept.label,
        conceptType: concept.concept_type,
        distributionMethod: concept.distribution_method,
        isVat: concept.is_vat,
        amountCents: concept.amount_cents,
      })),
      manualLines: row.breakdown_payload.manual_expenses.map((expense) => ({
        expenseId: expense.expense_id,
        ticketId: expense.ticket_id,
        concept: expense.concept,
        amountCents: expense.amount_cents,
      })),
    };
  });

  participants.sort((a, b) => {
    if (currentParticipantId) {
      if (a.participantId === currentParticipantId) return -1;
      if (b.participantId === currentParticipantId) return 1;
    }
    if (a.participantStatus !== b.participantStatus) {
      if (a.participantStatus === "active") return -1;
      if (b.participantStatus === "active") return 1;
    }
    if (a.totalDueCents !== b.totalDueCents) {
      return b.totalDueCents - a.totalDueCents;
    }
    return a.displayName.localeCompare(b.displayName, "es");
  });

  const sumParticipantDueCents = participants.reduce((acc, item) => acc + item.totalDueCents, 0);
  const reconciliationDeltaCents = snapshot.room_grand_total_cents - sumParticipantDueCents;

  const details = snapshot.snapshot_details;

  return {
    snapshotId: snapshot.id,
    roomId: snapshot.room_id,
    finalizedByParticipantId: snapshot.finalized_by_participant_id,
    currency: snapshot.currency,
    snapshotVersion: snapshot.snapshot_version,
    createdAt: snapshot.created_at,
    roomGrandTotalCents: snapshot.room_grand_total_cents,
    itemsTotalCents: snapshot.items_total_cents,
    manualExpensesTotalCents: snapshot.manual_expenses_total_cents,
    taxesTotalCents: snapshot.taxes_total_cents,
    tipsTotalCents: snapshot.tips_total_cents,
    othersTotalCents: snapshot.others_total_cents,
    discountsTotalCents: snapshot.discounts_total_cents,
    sumParticipantDueCents,
    reconciliationDeltaCents,
    tickets: (details?.tickets ?? []).map((t) => ({
      ticketId: t.ticket_id,
      title: t.title,
      merchantName: t.merchant_name,
      status: t.status,
      pricesIncludeVat: t.prices_include_vat,
      declaredTotalCents: t.declared_total_cents,
      itemsSubtotalCents: t.items_subtotal_cents,
    })),
    concepts: (details?.concepts ?? []).map((c) => ({
      conceptId: c.concept_id,
      ticketId: c.ticket_id,
      label: c.label,
      conceptType: c.concept_type,
      inputMode: c.input_mode,
      percentageValue: c.percentage_value,
      amountCents: c.amount_cents,
      distributionMethod: c.distribution_method,
      isVat: c.is_vat,
      allocations: c.allocations.map((a) => ({
        participantId: a.participant_id,
        amountCents: a.amount_cents,
      })),
    })),
    manualExpenses: (details?.manual_expenses ?? []).map((m) => ({
      expenseId: m.expense_id,
      ticketId: m.ticket_id,
      concept: m.concept,
      amountCents: m.amount_cents,
      allocations: m.allocations.map((a) => ({
        participantId: a.participant_id,
        amountCents: a.amount_cents,
      })),
    })),
    participants,
  };
}
