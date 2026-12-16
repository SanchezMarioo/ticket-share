import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateRoomBalance } from "@/features/balances/services/room-balance";
import type { RoomBalanceCalculationInput } from "@/features/balances/types/financial";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const P1_ID = "20000000-0000-4000-8000-000000000001";
const P2_ID = "20000000-0000-4000-8000-000000000002";
const P3_ID = "20000000-0000-4000-8000-000000000003";
const P4_ID = "20000000-0000-4000-8000-000000000004";
const T1_ID = "30000000-0000-4000-8000-000000000001";
const T2_ID = "30000000-0000-4000-8000-000000000002";
const I1_ID = "40000000-0000-4000-8000-000000000001";
const I2_ID = "40000000-0000-4000-8000-000000000002";

describe("Equivalencia Motor Financiero TypeScript <-> PostgreSQL finalize_room", () => {
  it("Escenario 1: reparto equal con 4 participantes activos elegibles (incluyendo consumo cero) da 200 céntimos a cada uno", () => {
    const input: RoomBalanceCalculationInput = {
      roomId: ROOM_ID,
      currency: "EUR",
      participants: [
        {
          id: P1_ID,
          roomId: ROOM_ID,
          kind: "registered",
          role: "host",
          status: "active",
          displayName: "P1",
          shortName: "P1",
          colorToken: "cobalt",
          userId: "user_1",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
        {
          id: P2_ID,
          roomId: ROOM_ID,
          kind: "registered",
          role: "participant",
          status: "active",
          displayName: "P2",
          shortName: "P2",
          colorToken: "teal",
          userId: "user_2",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
        {
          id: P3_ID,
          roomId: ROOM_ID,
          kind: "registered",
          role: "participant",
          status: "active",
          displayName: "P3",
          shortName: "P3",
          colorToken: "ochre",
          userId: "user_3",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
        {
          id: P4_ID,
          roomId: ROOM_ID,
          kind: "managed",
          role: "participant",
          status: "active",
          displayName: "P4",
          shortName: "P4",
          colorToken: "plum",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
      ],
      tickets: [
        {
          ticket: {
            id: T1_ID,
            roomId: ROOM_ID,
            title: "Ticket Equal",
            status: "active",
            ocrStatus: "none",
            declaredTotalCents: 1800,
          },
          eligibleParticipants: [
            {
              ticketId: T1_ID,
              participantId: P1_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
            {
              ticketId: T1_ID,
              participantId: P2_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
            {
              ticketId: T1_ID,
              participantId: P3_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
            {
              ticketId: T1_ID,
              participantId: P4_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
          ],
          products: [
            {
              id: I1_ID,
              ticketId: T1_ID,
              name: "Menú",
              unitPriceCents: 500,
              quantity: 2,
              unitOfMeasure: "unit",
              lineDiscountCents: 0,
              totalPriceCents: 1000,
              displayOrder: 0,
            },
          ],
          consumptions: [
            {
              id: "c1",
              ticketId: T1_ID,
              ticketItemId: I1_ID,
              participantId: P1_ID,
              quantity: 1,
              source: "self_assigned",
              status: "active",
            },
            {
              id: "c2",
              ticketId: T1_ID,
              ticketItemId: I1_ID,
              participantId: P2_ID,
              quantity: 1,
              source: "self_assigned",
              status: "active",
            },
          ],
        },
      ],
      manualExpenses: [],
      additionalConcepts: [
        {
          id: "50000000-0000-4000-8000-000000000001",
          roomId: ROOM_ID,
          ticketId: T1_ID,
          conceptType: "tip",
          label: "Propina 8 EUR",
          inputMode: "fixed_amount",
          amountCents: 800,
          distributionMethod: "equal",
        },
      ],
      policy: {
        equalDistributionScope: "all_eligible_active",
        globalConceptPercentageOrder: "discount_then_tip",
      },
    };

    const result = calculateRoomBalance(input);
    assert.equal(result.roomGrandTotalCents, 1800);
    assert.equal(result.reconciliationDeltaCents, 0);

    const byId = new Map(result.participants.map((p) => [p.participantId, p]));
    assert.equal(byId.get(P1_ID)?.tipsCents, 200);
    assert.equal(byId.get(P2_ID)?.tipsCents, 200);
    assert.equal(byId.get(P3_ID)?.tipsCents, 200);
    assert.equal(byId.get(P4_ID)?.tipsCents, 200);
    assert.equal(byId.get(P1_ID)?.totalDueCents, 700);
    assert.equal(byId.get(P2_ID)?.totalDueCents, 700);
    assert.equal(byId.get(P3_ID)?.totalDueCents, 200);
    assert.equal(byId.get(P4_ID)?.totalDueCents, 200);
  });

  it("rechaza activar accidentalmente positive_net_consumption_only en calculateRoomBalance", () => {
    const input: RoomBalanceCalculationInput = {
      roomId: ROOM_ID,
      currency: "EUR",
      participants: [
        {
          id: P1_ID,
          roomId: ROOM_ID,
          kind: "registered",
          role: "host",
          status: "active",
          displayName: "P1",
          shortName: "P1",
          colorToken: "cobalt",
          userId: "user_1",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
      ],
      tickets: [],
      manualExpenses: [],
      additionalConcepts: [],
      policy: {
        equalDistributionScope: "positive_net_consumption_only",
        globalConceptPercentageOrder: "discount_then_tip",
      },
    };

    assert.throws(
      () => calculateRoomBalance(input),
      (err: unknown) =>
        err instanceof Error &&
        "code" in err &&
        err.code === "UNSUPPORTED_EQUAL_DISTRIBUTION_SCOPE",
    );
  });

  it("Escenario 2: multi-ticket, sobrantes, frozen, gastos manuales, conceptos por ticket y globales (discount_then_tip)", () => {
    const input: RoomBalanceCalculationInput = {
      roomId: ROOM_ID,
      currency: "EUR",
      participants: [
        {
          id: P1_ID,
          roomId: ROOM_ID,
          kind: "registered",
          role: "host",
          status: "active",
          displayName: "P1",
          shortName: "P1",
          colorToken: "cobalt",
          userId: "user_1",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
        {
          id: P2_ID,
          roomId: ROOM_ID,
          kind: "registered",
          role: "participant",
          status: "active",
          displayName: "P2",
          shortName: "P2",
          colorToken: "teal",
          userId: "user_2",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
        {
          id: P3_ID,
          roomId: ROOM_ID,
          kind: "registered",
          role: "participant",
          status: "active",
          displayName: "P3",
          shortName: "P3",
          colorToken: "ochre",
          userId: "user_3",
          ticketParticipationScope: "future_only",
          confirmationStatus: "confirmed",
        },
        {
          id: P4_ID,
          roomId: ROOM_ID,
          kind: "guest",
          role: "participant",
          status: "left",
          leftHandlingStrategy: "keep_consumptions",
          displayName: "P4",
          shortName: "P4",
          colorToken: "rose",
          guestIdentityId: "guest_4",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
      ],
      tickets: [
        {
          ticket: {
            id: T1_ID,
            roomId: ROOM_ID,
            title: "Ticket 1",
            status: "active",
            ocrStatus: "none",
          },
          eligibleParticipants: [
            {
              ticketId: T1_ID,
              participantId: P1_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
            {
              ticketId: T1_ID,
              participantId: P2_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
            {
              ticketId: T1_ID,
              participantId: P4_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
          ],
          products: [
            {
              id: I1_ID,
              ticketId: T1_ID,
              name: "Ración 3x2",
              unitPriceCents: 500,
              quantity: 3,
              unitOfMeasure: "unit",
              grossTotalCents: 1500,
              lineDiscountCents: 500,
              totalPriceCents: 1000,
              promoLabel: "3x2",
              displayOrder: 0,
            },
          ],
          consumptions: [
            {
              id: "c1",
              ticketId: T1_ID,
              ticketItemId: I1_ID,
              participantId: P1_ID,
              quantity: 1,
              source: "self_assigned",
              status: "active",
            },
            {
              id: "c2",
              ticketId: T1_ID,
              ticketItemId: I1_ID,
              participantId: P4_ID,
              quantity: 1,
              source: "self_assigned",
              status: "frozen",
            },
          ],
        },
        {
          ticket: {
            id: T2_ID,
            roomId: ROOM_ID,
            title: "Ticket 2",
            status: "active",
            ocrStatus: "none",
          },
          eligibleParticipants: [
            {
              ticketId: T2_ID,
              participantId: P1_ID,
              isEligible: true,
              inclusionReason: "initial_scope",
            },
            {
              ticketId: T2_ID,
              participantId: P2_ID,
              isEligible: true,
              inclusionReason: "future_ticket_auto",
            },
            {
              ticketId: T2_ID,
              participantId: P3_ID,
              isEligible: true,
              inclusionReason: "future_ticket_auto",
            },
          ],
          products: [
            {
              id: I2_ID,
              ticketId: T2_ID,
              name: "Vino",
              unitPriceCents: 300,
              quantity: 2,
              unitOfMeasure: "unit",
              lineDiscountCents: 0,
              totalPriceCents: 600,
              displayOrder: 0,
            },
          ],
          consumptions: [
            {
              id: "c3",
              ticketId: T2_ID,
              ticketItemId: I2_ID,
              participantId: P2_ID,
              quantity: 2,
              source: "self_assigned",
              status: "active",
            },
          ],
        },
      ],
      manualExpenses: [
        {
          id: "60000000-0000-4000-8000-000000000001",
          roomId: ROOM_ID,
          ticketId: T1_ID,
          concept: "Bote",
          amountCents: 300,
          allocations: [
            { participantId: P1_ID, amountCents: 200 },
            { participantId: P2_ID, amountCents: 100 },
          ],
        },
        {
          id: "60000000-0000-4000-8000-000000000002",
          roomId: ROOM_ID,
          ticketId: null,
          concept: "Taxi",
          amountCents: 150,
          allocations: [{ participantId: P3_ID, amountCents: 150 }],
        },
      ],
      additionalConcepts: [
        {
          id: "50000000-0000-4000-8000-000000000011",
          roomId: ROOM_ID,
          ticketId: T1_ID,
          conceptType: "tax",
          label: "IVA T1 10%",
          inputMode: "percentage",
          percentageValue: 10,
          distributionMethod: "proportional",
        },
        {
          id: "50000000-0000-4000-8000-000000000012",
          roomId: ROOM_ID,
          ticketId: T2_ID,
          conceptType: "other",
          label: "Servicio T2",
          inputMode: "fixed_amount",
          amountCents: 100,
          distributionMethod: "proportional",
        },
        {
          id: "50000000-0000-4000-8000-000000000013",
          roomId: ROOM_ID,
          ticketId: T2_ID,
          conceptType: "tip",
          label: "Propina T2 equal",
          inputMode: "fixed_amount",
          amountCents: 800,
          distributionMethod: "equal",
        },
        {
          id: "50000000-0000-4000-8000-000000000014",
          roomId: ROOM_ID,
          ticketId: null,
          conceptType: "discount",
          label: "Dto global",
          inputMode: "fixed_amount",
          amountCents: 200,
          distributionMethod: "proportional",
        },
        {
          id: "50000000-0000-4000-8000-000000000015",
          roomId: ROOM_ID,
          ticketId: null,
          conceptType: "tip",
          label: "Propina global 10%",
          inputMode: "percentage",
          percentageValue: 10,
          distributionMethod: "proportional",
        },
        {
          id: "50000000-0000-4000-8000-000000000016",
          roomId: ROOM_ID,
          ticketId: null,
          conceptType: "tax",
          label: "Tasa global",
          inputMode: "fixed_amount",
          amountCents: 99,
          distributionMethod: "proportional",
        },
      ],
      policy: {
        equalDistributionScope: "all_eligible_active",
        globalConceptPercentageOrder: "discount_then_tip",
      },
    };

    const result = calculateRoomBalance(input);
    assert.equal(result.roomGrandTotalCents, 3089);
    assert.equal(result.reconciliationDeltaCents, 0);

    const byId = new Map(result.participants.map((p) => [p.participantId, p]));
    assert.deepEqual(
      {
        p1: {
          explicit: byId.get(P1_ID)?.explicitItemsCents,
          leftover: byId.get(P1_ID)?.leftoverItemsCents,
          manual: byId.get(P1_ID)?.manualExpensesCents,
          taxes: byId.get(P1_ID)?.taxesCents,
          tips: byId.get(P1_ID)?.tipsCents,
          others: byId.get(P1_ID)?.othersCents,
          discounts: byId.get(P1_ID)?.discountsCents,
          adj: byId.get(P1_ID)?.centAdjustmentCents,
          due: byId.get(P1_ID)?.totalDueCents,
        },
        p2: {
          explicit: byId.get(P2_ID)?.explicitItemsCents,
          leftover: byId.get(P2_ID)?.leftoverItemsCents,
          manual: byId.get(P2_ID)?.manualExpensesCents,
          taxes: byId.get(P2_ID)?.taxesCents,
          tips: byId.get(P2_ID)?.tipsCents,
          others: byId.get(P2_ID)?.othersCents,
          discounts: byId.get(P2_ID)?.discountsCents,
          adj: byId.get(P2_ID)?.centAdjustmentCents,
          due: byId.get(P2_ID)?.totalDueCents,
        },
        p3: {
          explicit: byId.get(P3_ID)?.explicitItemsCents,
          leftover: byId.get(P3_ID)?.leftoverItemsCents,
          manual: byId.get(P3_ID)?.manualExpensesCents,
          taxes: byId.get(P3_ID)?.taxesCents,
          tips: byId.get(P3_ID)?.tipsCents,
          others: byId.get(P3_ID)?.othersCents,
          discounts: byId.get(P3_ID)?.discountsCents,
          adj: byId.get(P3_ID)?.centAdjustmentCents,
          due: byId.get(P3_ID)?.totalDueCents,
        },
        p4: {
          explicit: byId.get(P4_ID)?.explicitItemsCents,
          leftover: byId.get(P4_ID)?.leftoverItemsCents,
          manual: byId.get(P4_ID)?.manualExpensesCents,
          taxes: byId.get(P4_ID)?.taxesCents,
          tips: byId.get(P4_ID)?.tipsCents,
          others: byId.get(P4_ID)?.othersCents,
          discounts: byId.get(P4_ID)?.discountsCents,
          adj: byId.get(P4_ID)?.centAdjustmentCents,
          due: byId.get(P4_ID)?.totalDueCents,
        },
      },
      {
        p1: {
          explicit: 334,
          leftover: 167,
          manual: 200,
          taxes: 81,
          tips: 311,
          others: 0,
          discounts: 63,
          adj: 4,
          due: 1030,
        },
        p2: {
          explicit: 600,
          leftover: 166,
          manual: 100,
          taxes: 64,
          tips: 334,
          others: 100,
          discounts: 96,
          adj: 1,
          due: 1268,
        },
        p3: {
          explicit: 0,
          leftover: 0,
          manual: 150,
          taxes: 0,
          tips: 266,
          others: 0,
          discounts: 0,
          adj: 0,
          due: 416,
        },
        p4: {
          explicit: 333,
          leftover: 0,
          manual: 0,
          taxes: 54,
          tips: 29,
          others: 0,
          discounts: 41,
          adj: 1,
          due: 375,
        },
      },
    );
  });
});
