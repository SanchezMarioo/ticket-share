import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  guestRoomBalanceSnapshotRpcSchema,
  roomBalanceSnapshotRowSchema,
  participantBalanceSnapshotRowSchema,
} from "@/features/balances/schemas/snapshot.schema";
import { buildFinalizedRoomBalanceData } from "@/features/balances/services/snapshot-service";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const SNAP_ID = "90000000-0000-4000-8000-000000000001";
const P1_HOST = "20000000-0000-4000-8000-000000000101";
const P2_GUEST = "20000000-0000-4000-8000-000000000102";
const P3_MANAGED = "20000000-0000-4000-8000-000000000103";
const P4_LEFT = "20000000-0000-4000-8000-000000000104";
const T1_ID = "30000000-0000-4000-8000-000000000101";

describe("Fase 15 — Snapshots definitivos e historial inmutable", () => {
  it("mapea exactamente el snapshot persistido sin recalcular ni alterar céntimos y preserva desglose de tickets e invitado", () => {
    const now = "2026-12-17T18:00:00.000Z";
    const snapshot = roomBalanceSnapshotRowSchema.parse({
      id: SNAP_ID,
      room_id: ROOM_ID,
      finalized_by_participant_id: P1_HOST,
      currency: "EUR",
      room_grand_total_cents: 2300,
      items_total_cents: 2000,
      manual_expenses_total_cents: 0,
      taxes_total_cents: 200,
      tips_total_cents: 200,
      others_total_cents: 0,
      discounts_total_cents: 100,
      snapshot_version: 1,
      snapshot_details: {
        tickets: [
          {
            ticket_id: T1_ID,
            title: "Cena TierraAstur",
            merchant_name: "Tierra Astur",
            status: "active",
            prices_include_vat: false,
            declared_total_cents: 2200,
            items_subtotal_cents: 2000,
          },
        ],
        concepts: [
          {
            concept_id: "50000000-0000-4000-8000-000000000001",
            ticket_id: T1_ID,
            label: "IVA (10%)",
            concept_type: "tax",
            input_mode: "percentage",
            percentage_value: 10,
            amount_cents: 200,
            distribution_method: "proportional",
            is_vat: true,
            allocations: [
              { participant_id: P1_HOST, amount_cents: 100 },
              { participant_id: P2_GUEST, amount_cents: 100 },
            ],
          },
        ],
        manual_expenses: [],
      },
      created_at: now,
    });

    const participantRows = [
      participantBalanceSnapshotRowSchema.parse({
        id: "60000000-0000-4000-8000-000000000001",
        snapshot_id: SNAP_ID,
        room_id: ROOM_ID,
        participant_id: P1_HOST,
        participant_name_snapshot: "Mario",
        participant_color_snapshot: "cobalt",
        explicit_items_cents: 1000,
        leftover_items_cents: 0,
        manual_expenses_cents: 0,
        taxes_cents: 100,
        tips_cents: 100,
        others_cents: 0,
        discounts_cents: 50,
        cent_adjustment_cents: 0,
        total_due_cents: 1150,
        breakdown_payload: {
          explicit: 1000,
          leftover: 0,
          manual: 0,
          taxes: 100,
          tips: 100,
          others: 0,
          discounts: 50,
          adj: 0,
          items: [
            {
              item_id: "40000000-0000-4000-8000-000000000001",
              ticket_id: T1_ID,
              ticket_title: "Cena TierraAstur",
              item_name: "Cachopo",
              item_quantity: 2,
              item_total_price_cents: 2000,
              explicit_quantity: 1,
              explicit_cents: 1000,
              leftover_cents: 0,
              total_cents: 1000,
            },
          ],
          concepts: [],
          manual_expenses: [],
        },
        created_at: now,
      }),
      participantBalanceSnapshotRowSchema.parse({
        id: "60000000-0000-4000-8000-000000000002",
        snapshot_id: SNAP_ID,
        room_id: ROOM_ID,
        participant_id: P2_GUEST,
        participant_name_snapshot: "Invitada Laura",
        participant_color_snapshot: "ochre",
        explicit_items_cents: 1000,
        leftover_items_cents: 0,
        manual_expenses_cents: 0,
        taxes_cents: 100,
        tips_cents: 100,
        others_cents: 0,
        discounts_cents: 50,
        cent_adjustment_cents: 0,
        total_due_cents: 1150,
        breakdown_payload: {
          explicit: 1000,
          leftover: 0,
          manual: 0,
          taxes: 100,
          tips: 100,
          others: 0,
          discounts: 50,
          adj: 0,
          items: [],
          concepts: [],
          manual_expenses: [],
        },
        created_at: now,
      }),
      participantBalanceSnapshotRowSchema.parse({
        id: "60000000-0000-4000-8000-000000000003",
        snapshot_id: SNAP_ID,
        room_id: ROOM_ID,
        participant_id: P3_MANAGED,
        participant_name_snapshot: "Sin móvil",
        participant_color_snapshot: "plum",
        explicit_items_cents: 0,
        leftover_items_cents: 0,
        manual_expenses_cents: 0,
        taxes_cents: 0,
        tips_cents: 0,
        others_cents: 0,
        discounts_cents: 0,
        cent_adjustment_cents: 0,
        total_due_cents: 0,
        breakdown_payload: {
          explicit: 0,
          leftover: 0,
          manual: 0,
          taxes: 0,
          tips: 0,
          others: 0,
          discounts: 0,
          adj: 0,
        },
        created_at: now,
      }),
    ];

    const data = buildFinalizedRoomBalanceData({
      snapshot,
      participantRows: [
        participantRows[0]!,
        {
          ...participantRows[1]!,
          participantKind: "guest",
          participantRole: "participant",
          participantStatus: "active",
        },
        {
          ...participantRows[2]!,
          participantKind: "managed",
          participantRole: "participant",
          participantStatus: "active",
        },
      ],
      currentParticipantId: P2_GUEST,
    });

    assert.equal(data.roomGrandTotalCents, 2300);
    assert.equal(data.sumParticipantDueCents, 2300);
    assert.equal(data.reconciliationDeltaCents, 0);
    assert.equal(data.tickets.length, 1);
    assert.equal(data.concepts.length, 1);
    // Current guest sorted first
    assert.equal(data.participants[0]?.participantId, P2_GUEST);
    assert.equal(data.participants[0]?.participantKind, "guest");
    assert.equal(data.participants[1]?.itemLines.length, 1);

    // Also validates RPC payload schema used by get_guest_room_balance_snapshot
    const rpcParsed = guestRoomBalanceSnapshotRpcSchema.parse({
      snapshot,
      participant_snapshots: [
        {
          ...participantRows[1]!,
          participant_kind: "guest",
          participant_role: "participant",
          participant_status: "active",
        },
        {
          ...participantRows[0]!,
          participant_kind: "registered",
          participant_role: "host",
          participant_status: "active",
        },
        {
          ...participantRows[2]!,
          participant_kind: "managed",
          participant_role: "participant",
          participant_status: "left",
        },
      ],
    });
    assert.equal(rpcParsed.participant_snapshots[2]?.participant_status, "left");
    assert.notEqual(P4_LEFT, P3_MANAGED);
  });
});
