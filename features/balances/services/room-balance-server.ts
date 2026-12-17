import "server-only";

import {
  participantBalanceSnapshotRowSchema,
  roomBalanceSnapshotRowSchema,
} from "@/features/balances/schemas/snapshot.schema";
import {
  loadRoomAdditionalConceptsForRegisteredUser,
  loadRoomAdditionalConceptsForGuestSession,
} from "@/features/balances/services/additional-concept-server";
import {
  computeProvisionalRoomBalance,
  type ProvisionalRoomBalanceData,
} from "@/features/balances/services/provisional-balance";
import { buildFinalizedRoomBalanceData } from "@/features/balances/services/snapshot-service";
import type { ManualExpenseInput } from "@/features/balances/types/financial";
import type { FinalizedRoomBalanceData } from "@/features/balances/types/snapshot";
import { createGuestRoomRepository } from "@/features/rooms/repositories/guest-room-repository";
import { loadGuestRoomDetail, loadInitialRoomDetail } from "@/features/rooms/services/room-server";
import type { RoomDetailData, RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import {
  loadRoomTicketsForGuestSession,
  loadRoomTicketsForRegisteredUser,
} from "@/features/tickets/services/ticket-server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types/common";

export interface LoadedRoomBalancePageData {
  detail: RoomDetailData | null;
  provisionalBalance: ProvisionalRoomBalanceData | null;
  finalizedBalance: FinalizedRoomBalanceData | null;
}

export async function loadRoomManualExpensesForRegisteredUser(
  roomId: string,
): Promise<ManualExpenseInput[]> {
  const supabase = createServerSupabaseClient();
  const [expensesRes, allocsRes] = await Promise.all([
    supabase
      .from("manual_expenses")
      .select("id, room_id, ticket_id, concept, amount_cents")
      .eq("room_id", roomId),
    supabase
      .from("manual_expense_allocations")
      .select("manual_expense_id, participant_id, amount_cents")
      .eq("room_id", roomId),
  ]);

  if (expensesRes.error || allocsRes.error || !expensesRes.data || expensesRes.data.length === 0) {
    return [];
  }

  const allocsMap = new Map<string, Array<{ participantId: string; amountCents: number }>>();
  for (const row of allocsRes.data ?? []) {
    const list = allocsMap.get(row.manual_expense_id) ?? [];
    list.push({ participantId: row.participant_id, amountCents: row.amount_cents });
    allocsMap.set(row.manual_expense_id, list);
  }

  return expensesRes.data.map((row) => ({
    id: row.id,
    roomId: row.room_id,
    ticketId: row.ticket_id,
    concept: row.concept,
    amountCents: row.amount_cents,
    allocations: allocsMap.get(row.id) ?? [],
  }));
}

/**
 * Loads persisted immutable snapshots for a finalized room via Clerk + RLS without recalculating from live tables.
 */
export async function loadFinalizedRoomSnapshotForRegisteredUser(
  roomId: string,
  roomParticipants: readonly RoomParticipantSummary[],
  currentParticipantId?: string,
): Promise<ActionResult<FinalizedRoomBalanceData | null>> {
  const supabase = createServerSupabaseClient();

  const snapshotRes = await supabase
    .from("room_balance_snapshots")
    .select(
      "id, room_id, finalized_by_participant_id, currency, room_grand_total_cents, items_total_cents, manual_expenses_total_cents, taxes_total_cents, tips_total_cents, others_total_cents, discounts_total_cents, snapshot_version, snapshot_details, created_at",
    )
    .eq("room_id", roomId)
    .maybeSingle();

  if (snapshotRes.error) {
    return {
      ok: false,
      error: "No pudimos consultar el snapshot histórico de esta sala.",
    };
  }

  if (!snapshotRes.data) {
    return { ok: true, data: null };
  }

  const snapshotParsed = roomBalanceSnapshotRowSchema.safeParse(snapshotRes.data);
  if (!snapshotParsed.success) {
    return {
      ok: false,
      error: "El snapshot guardado de la sala tiene un formato inesperado.",
    };
  }

  const participantRes = await supabase
    .from("participant_balance_snapshots")
    .select(
      "id, snapshot_id, room_id, participant_id, participant_name_snapshot, participant_color_snapshot, explicit_items_cents, leftover_items_cents, manual_expenses_cents, taxes_cents, tips_cents, others_cents, discounts_cents, cent_adjustment_cents, total_due_cents, breakdown_payload, created_at",
    )
    .eq("snapshot_id", snapshotParsed.data.id)
    .eq("room_id", roomId);

  if (participantRes.error) {
    return {
      ok: false,
      error: "No pudimos recuperar los balances individuales del snapshot definitivo.",
    };
  }

  try {
    const participantRows = (participantRes.data ?? []).map((row) =>
      participantBalanceSnapshotRowSchema.parse(row),
    );
    const data = buildFinalizedRoomBalanceData({
      snapshot: snapshotParsed.data,
      participantRows,
      roomParticipants,
      currentParticipantId,
    });
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: "No pudimos interpretar los balances históricos de esta sala.",
    };
  }
}

/**
 * Loads persisted immutable snapshots for a finalized room via verified `ts_guest_session` RPC.
 */
export async function loadFinalizedRoomSnapshotForGuestSession(
  sessionTokenHash: string,
  roomId: string,
  roomParticipants: readonly RoomParticipantSummary[],
  currentParticipantId?: string,
): Promise<ActionResult<FinalizedRoomBalanceData | null>> {
  try {
    const repo = createGuestRoomRepository();
    const payload = await repo.getGuestRoomBalanceSnapshot(sessionTokenHash, roomId);
    if (!payload) {
      return { ok: true, data: null };
    }

    const data = buildFinalizedRoomBalanceData({
      snapshot: payload.snapshot,
      participantRows: payload.participant_snapshots.map((item) => ({
        ...item,
        participantKind: item.participant_kind,
        participantRole: item.participant_role,
        participantStatus: item.participant_status,
      })),
      roomParticipants,
      currentParticipantId,
    });
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: "No pudimos consultar el balance definitivo de esta sala para tu sesión.",
    };
  }
}

/**
 * Loads either the immutable snapshot (when finalized) or provisional room balance (when open/locked) via Clerk + RLS.
 */
export async function loadRoomProvisionalBalanceForRegisteredUser(
  roomId: string,
  internalUserId: string,
): Promise<ActionResult<LoadedRoomBalancePageData>> {
  const detailResult = await loadInitialRoomDetail(roomId, internalUserId);
  if (!detailResult.ok) {
    return { ok: false, error: detailResult.error };
  }
  if (!detailResult.data) {
    return { ok: true, data: { detail: null, provisionalBalance: null, finalizedBalance: null } };
  }

  const detail = detailResult.data;

  if (detail.room.status === "finalizada") {
    const snapResult = await loadFinalizedRoomSnapshotForRegisteredUser(
      roomId,
      detail.participants,
      detail.currentParticipant.id,
    );
    if (!snapResult.ok) {
      return { ok: false, error: snapResult.error };
    }
    return {
      ok: true,
      data: {
        detail,
        provisionalBalance: null,
        finalizedBalance: snapResult.data,
      },
    };
  }

  const isHost = detail.currentParticipant.role === "host";
  const [ticketsResult, conceptsResult, manualExpenses] = await Promise.all([
    loadRoomTicketsForRegisteredUser(roomId, isHost),
    loadRoomAdditionalConceptsForRegisteredUser(roomId),
    loadRoomManualExpensesForRegisteredUser(roomId),
  ]);

  if (!ticketsResult.ok) {
    return { ok: false, error: ticketsResult.error };
  }
  if (!conceptsResult.ok) {
    return { ok: false, error: conceptsResult.error };
  }

  try {
    const provisionalBalance = computeProvisionalRoomBalance({
      roomId: detail.room.id,
      currency: detail.room.currency,
      participants: detail.participants,
      tickets: ticketsResult.data,
      additionalConcepts: conceptsResult.data,
      manualExpenses,
      currentParticipantId: detail.currentParticipant.id,
    });

    return { ok: true, data: { detail, provisionalBalance, finalizedBalance: null } };
  } catch {
    return {
      ok: false,
      error: "No pudimos calcular el balance provisional con los datos actuales de la sala.",
    };
  }
}

/**
 * Loads either the immutable snapshot (when finalized) or provisional room balance (when open/locked) via `ts_guest_session`.
 */
export async function loadRoomProvisionalBalanceForGuestSession(
  sessionTokenHash: string,
  roomId: string,
): Promise<ActionResult<LoadedRoomBalancePageData>> {
  const guestResult = await loadGuestRoomDetail(roomId, sessionTokenHash);
  if (!guestResult.ok) {
    return { ok: false, error: guestResult.error };
  }
  if (!guestResult.data) {
    return { ok: true, data: { detail: null, provisionalBalance: null, finalizedBalance: null } };
  }

  const detail = guestResult.data;

  if (detail.room.status === "finalizada") {
    const snapResult = await loadFinalizedRoomSnapshotForGuestSession(
      sessionTokenHash,
      roomId,
      detail.participants,
      detail.currentParticipant.id,
    );
    if (!snapResult.ok) {
      return { ok: false, error: snapResult.error };
    }
    return {
      ok: true,
      data: {
        detail,
        provisionalBalance: null,
        finalizedBalance: snapResult.data,
      },
    };
  }

  const [ticketsResult, conceptsResult] = await Promise.all([
    loadRoomTicketsForGuestSession(sessionTokenHash, roomId),
    loadRoomAdditionalConceptsForGuestSession(sessionTokenHash, roomId),
  ]);

  if (!ticketsResult.ok) {
    return { ok: false, error: ticketsResult.error };
  }
  if (!conceptsResult.ok) {
    return { ok: false, error: conceptsResult.error };
  }

  try {
    const provisionalBalance = computeProvisionalRoomBalance({
      roomId: detail.room.id,
      currency: detail.room.currency,
      participants: detail.participants,
      tickets: ticketsResult.data,
      additionalConcepts: conceptsResult.data,
      manualExpenses: [],
      currentParticipantId: detail.currentParticipant.id,
    });

    return { ok: true, data: { detail, provisionalBalance, finalizedBalance: null } };
  } catch {
    return {
      ok: false,
      error: "No pudimos calcular el balance provisional de esta sala para tu sesión.",
    };
  }
}
