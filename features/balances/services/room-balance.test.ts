import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FinancialDomainError } from "@/features/balances/services/amount-calculator";
import { calculateRoomBalance } from "@/features/balances/services/room-balance";
import type { RoomBalanceCalculationInput } from "@/features/balances/types/financial";

function makeComplexRoomInput(): RoomBalanceCalculationInput {
  return {
    roomId: "room-master",
    currency: "EUR",
    participants: [
      {
        id: "p-host",
        roomId: "room-master",
        kind: "registered",
        userId: "user-host",
        role: "host",
        status: "active",
        displayName: "Mario",
        shortName: "Mario",
        colorToken: "cobalt",
        ticketParticipationScope: "all_existing_and_future",
        confirmationStatus: "confirmed",
      },
      {
        id: "p-guest",
        roomId: "room-master",
        kind: "guest",
        guestIdentityId: "guest-1",
        role: "participant",
        status: "active",
        displayName: "Lucía",
        shortName: "Lucía",
        colorToken: "teal",
        ticketParticipationScope: "all_existing_and_future",
        confirmationStatus: "confirmed",
      },
      {
        id: "p-managed",
        roomId: "room-master",
        kind: "managed",
        role: "participant",
        status: "active",
        displayName: "Carlos",
        shortName: "Carlos",
        colorToken: "ochre",
        ticketParticipationScope: "future_only",
        confirmationStatus: "pending",
      },
      {
        id: "p-left",
        roomId: "room-master",
        kind: "registered",
        userId: "user-left",
        role: "participant",
        status: "left",
        leftHandlingStrategy: "keep_consumptions",
        displayName: "Elena",
        shortName: "Elena",
        colorToken: "rose",
        ticketParticipationScope: "all_existing_and_future",
        confirmationStatus: "confirmed",
      },
    ],
    tickets: [
      {
        ticket: {
          id: "t-cena",
          roomId: "room-master",
          title: "Cena La Tasca",
          status: "active",
          ocrStatus: "completed",
          declaredTotalCents: 3730,
        },
        eligibleParticipants: [
          {
            ticketId: "t-cena",
            participantId: "p-host",
            isEligible: true,
            inclusionReason: "initial_scope",
          },
          {
            ticketId: "t-cena",
            participantId: "p-guest",
            isEligible: true,
            inclusionReason: "initial_scope",
          },
          {
            ticketId: "t-cena",
            participantId: "p-managed",
            isEligible: false,
            inclusionReason: "future_ticket_auto",
          },
          {
            ticketId: "t-cena",
            participantId: "p-left",
            isEligible: true,
            inclusionReason: "initial_scope",
          },
        ],
        products: [
          {
            id: "item-jamon",
            ticketId: "t-cena",
            name: "Jamón ibérico",
            unitPriceCents: 1800,
            quantity: 1,
            unitOfMeasure: "unit",
            lineDiscountCents: 0,
            totalPriceCents: 1800,
            displayOrder: 0,
          },
          {
            id: "item-vino",
            ticketId: "t-cena",
            name: "Copas de vino",
            unitPriceCents: 400,
            quantity: 3,
            unitOfMeasure: "unit",
            grossTotalCents: 1200,
            lineDiscountCents: 200,
            totalPriceCents: 1000,
            promoLabel: "3 copas promo",
            displayOrder: 1,
          },
        ],
        consumptions: [
          // Jamón: Elena (left/frozen) ate 0.5 (900 cents). Remaining 0.5 (900 cents) -> Mario + Lucía active (450 each)
          {
            id: "cons-1",
            ticketItemId: "item-jamon",
            ticketId: "t-cena",
            participantId: "p-left",
            quantity: 0.5,
            source: "self_assigned",
            status: "frozen",
          },
          // Vino (3 = 1000 cents): Mario 1.25 + Lucía 0.25 -> 1.50 assigned (500 cents -> 417 + 83);
          // Remaining 1.50 (500 cents) -> Mario + Lucía (250 each). Carlos is ineligible, Elena is left.
          {
            id: "cons-2",
            ticketItemId: "item-vino",
            ticketId: "t-cena",
            participantId: "p-host",
            quantity: 1.25,
            source: "self_assigned",
            status: "active",
          },
          {
            id: "cons-3",
            ticketItemId: "item-vino",
            ticketId: "t-cena",
            participantId: "p-guest",
            quantity: 0.25,
            source: "self_assigned",
            status: "active",
          },
        ],
      },
      {
        ticket: {
          id: "t-postre",
          roomId: "room-master",
          title: "Heladería",
          status: "active",
          ocrStatus: "none",
          declaredTotalCents: 1000,
        },
        eligibleParticipants: [
          {
            ticketId: "t-postre",
            participantId: "p-host",
            isEligible: true,
            inclusionReason: "initial_scope",
          },
          {
            ticketId: "t-postre",
            participantId: "p-guest",
            isEligible: true,
            inclusionReason: "initial_scope",
          },
          {
            ticketId: "t-postre",
            participantId: "p-managed",
            isEligible: true,
            inclusionReason: "future_ticket_auto",
          },
        ],
        products: [
          {
            id: "item-helado",
            ticketId: "t-postre",
            name: "Tarrina familiar",
            unitPriceCents: 1200,
            quantity: 1,
            unitOfMeasure: "unit",
            lineDiscountCents: 0,
            totalPriceCents: 1200,
            displayOrder: 0,
          },
        ],
        // Completely unassigned -> 400 cents each to Mario, Lucía, Carlos
        consumptions: [],
      },
    ],
    manualExpenses: [
      {
        id: "me-ticket",
        roomId: "room-master",
        ticketId: "t-cena",
        concept: "Pan extra",
        amountCents: 150,
        allocations: [{ participantId: "p-guest", amountCents: 150 }],
      },
      {
        id: "me-room",
        roomId: "room-master",
        ticketId: null,
        concept: "Parking compartido",
        amountCents: 600,
        allocations: [
          { participantId: "p-host", amountCents: 300 },
          { participantId: "p-managed", amountCents: 300 },
        ],
      },
    ],
    additionalConcepts: [
      // Ticket 1: fixed tax 280 proportional (10% of 2800), fixed discount 200 equal, fixed tip 500 manual
      {
        id: "ac-t1-tax",
        roomId: "room-master",
        ticketId: "t-cena",
        conceptType: "tax",
        label: "IVA mesa",
        inputMode: "fixed_amount",
        amountCents: 280,
        distributionMethod: "proportional",
      },
      {
        id: "ac-t1-disc",
        roomId: "room-master",
        ticketId: "t-cena",
        conceptType: "discount",
        label: "Cupón 2 €",
        inputMode: "fixed_amount",
        amountCents: 200,
        distributionMethod: "equal",
      },
      {
        id: "ac-t1-tip",
        roomId: "room-master",
        ticketId: "t-cena",
        conceptType: "tip",
        label: "Propina camarero",
        inputMode: "fixed_amount",
        amountCents: 500,
        distributionMethod: "manual",
        manualAllocations: [
          { participantId: "p-host", amountCents: 250 },
          { participantId: "p-guest", amountCents: 250 },
        ],
      },
      // Room-global: 10% discount over 4000 cents items (= 400), then 10% tip over 3600 cents (= 360)
      {
        id: "ac-room-disc",
        roomId: "room-master",
        ticketId: null,
        conceptType: "discount",
        label: "Descuento fidelidad 10%",
        inputMode: "percentage",
        percentageValue: 10,
        distributionMethod: "proportional",
      },
      {
        id: "ac-room-tip",
        roomId: "room-master",
        ticketId: null,
        conceptType: "tip",
        label: "Propina grupo 10%",
        inputMode: "percentage",
        percentageValue: 10,
        distributionMethod: "proportional",
      },
    ],
    policy: {
      equalDistributionScope: "positive_net_consumption_only",
      globalConceptPercentageOrder: "discount_then_tip",
    },
  };
}

describe("Balances por participante, por ticket y global de sala (Grupo 6)", () => {
  it("calcula exactamente balances individuales, por ticket y globales sin perder ni duplicar céntimos", () => {
    const result = calculateRoomBalance(makeComplexRoomInput());

    // Items: t-cena (1800 + 1000 = 2800) + t-postre (1200) = 4000
    assert.equal(result.itemsTotalCents, 4000);
    // Manual expenses: t-cena (150) + room (600) = 750
    assert.equal(result.manualExpensesTotalCents, 750);
    // Taxes: 280 (t-cena)
    assert.equal(result.taxesTotalCents, 280);
    // Discounts: 200 (t-cena) + 400 (10% of 4000 items global) = 600
    assert.equal(result.discountsTotalCents, 600);
    // Tips: 500 (t-cena) + 360 (10% of (4000 - 400) global post-discount!) = 860
    assert.equal(result.tipsTotalCents, 860);
    // Grand Total = 4000 + 750 + 280 + 860 - 600 = 5290
    assert.equal(result.roomGrandTotalCents, 5290);
    assert.equal(result.sumParticipantDueCents, 5290);
    assert.equal(result.reconciliationDeltaCents, 0);

    // Check Ticket 1 vs Ticket 2 summaries + declared mismatch diagnostic on t-postre
    const cenaTicket = result.tickets.find((t) => t.ticketId === "t-cena");
    const postreTicket = result.tickets.find((t) => t.ticketId === "t-postre");
    assert.equal(cenaTicket?.computedGrandTotalCents, 2800 + 150 + 280 + 500 - 200); // 3530
    assert.equal(cenaTicket?.declaredDiscrepancyCents, -200); // 3530 - 3730 = -200 (missing item on ticket!)
    assert.equal(postreTicket?.computedGrandTotalCents, 1200);
    assert.equal(postreTicket?.declaredDiscrepancyCents, 200); // 1200 - 1000 = +200

    assert.equal(
      result.diagnostics.filter((d) => d.code === "TICKET_DECLARED_TOTAL_MISMATCH").length,
      2,
    );

    // Verify Elena (`p-left`) paid frozen explicit jamon (900) + proportional IVA (90) + global disc/tip, NO leftovers!
    const elena = result.participants.find((p) => p.participantId === "p-left");
    assert.equal(elena?.explicitItemsCents, 900);
    assert.equal(elena?.leftoverItemsCents, 0);

    // Verify Carlos (`p-managed`, future_only on t-postre) only received t-postre items (400) + global parking/disc/tip
    const carlos = result.participants.find((p) => p.participantId === "p-managed");
    assert.equal(carlos?.itemsTotalCents, 400);
    assert.equal(carlos?.globalManualExpensesCents, 300);
    assert.equal(carlos?.ticketBreakdowns.length, 1);
    assert.equal(carlos?.ticketBreakdowns[0]?.ticketId, "t-postre");
  });

  it("produce resultados exactamente invariantes al invertir el orden de todos los arrays de entrada", () => {
    const original = makeComplexRoomInput();
    const reversed: RoomBalanceCalculationInput = {
      ...original,
      participants: [...original.participants].reverse(),
      tickets: [...original.tickets].reverse().map((t) => ({
        ...t,
        eligibleParticipants: [...t.eligibleParticipants].reverse(),
        products: [...t.products].reverse(),
        consumptions: [...t.consumptions].reverse(),
      })),
      manualExpenses: [...original.manualExpenses].reverse().map((m) => ({
        ...m,
        allocations: [...m.allocations].reverse(),
      })),
      additionalConcepts: [...original.additionalConcepts].reverse(),
    };

    const resA = calculateRoomBalance(original);
    const resB = calculateRoomBalance(reversed);

    assert.equal(resA.roomGrandTotalCents, resB.roomGrandTotalCents);
    assert.equal(resA.sumParticipantDueCents, resB.sumParticipantDueCents);
    assert.equal(resA.reconciliationDeltaCents, resB.reconciliationDeltaCents);

    for (const pA of resA.participants) {
      const pB = resB.participants.find((p) => p.participantId === pA.participantId);
      assert.ok(pB);
      assert.equal(pB.explicitItemsCents, pA.explicitItemsCents);
      assert.equal(pB.leftoverItemsCents, pA.leftoverItemsCents);
      assert.equal(pB.manualExpensesCents, pA.manualExpensesCents);
      assert.equal(pB.taxesCents, pA.taxesCents);
      assert.equal(pB.tipsCents, pA.tipsCents);
      assert.equal(pB.discountsCents, pA.discountsCents);
      assert.equal(pB.centAdjustmentCents, pA.centAdjustmentCents);
      assert.equal(pB.totalDueCents, pA.totalDueCents);
    }
  });

  it("detecta diagnósticos cuando descuentos exceden consumo bruto, o faltan elegibles en sobrantes/conceptos", () => {
    const res = calculateRoomBalance({
      roomId: "r-diag",
      currency: "EUR",
      participants: [
        {
          id: "p1",
          roomId: "r-diag",
          kind: "registered",
          userId: "u1",
          role: "host",
          status: "active",
          displayName: "Ana",
          shortName: "Ana",
          colorToken: "teal",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
        {
          id: "p2",
          roomId: "r-diag",
          kind: "guest",
          guestIdentityId: "g2",
          role: "participant",
          status: "active",
          displayName: "Beto",
          shortName: "Beto",
          colorToken: "cobalt",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "pending",
        },
      ],
      tickets: [
        {
          ticket: {
            id: "t1",
            roomId: "r-diag",
            title: "Ticket único",
            status: "active",
            ocrStatus: "none",
          },
          eligibleParticipants: [
            {
              ticketId: "t1",
              participantId: "p1",
              isEligible: true,
              inclusionReason: "initial_scope",
            },
          ],
          products: [
            {
              id: "item-1",
              ticketId: "t1",
              name: "Menú",
              unitPriceCents: 1000,
              quantity: 1,
              unitOfMeasure: "unit",
              lineDiscountCents: 0,
              totalPriceCents: 1000,
              displayOrder: 0,
            },
          ],
          consumptions: [
            {
              id: "c1",
              ticketItemId: "item-1",
              ticketId: "t1",
              participantId: "p1",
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
          id: "disc-beto",
          roomId: "r-diag",
          ticketId: null,
          conceptType: "discount",
          label: "Bono manual a Beto sin consumo",
          inputMode: "fixed_amount",
          amountCents: 200,
          distributionMethod: "manual",
          manualAllocations: [{ participantId: "p2", amountCents: 200 }],
        },
      ],
      policy: {
        equalDistributionScope: "positive_net_consumption_only",
        globalConceptPercentageOrder: "discount_then_tip",
      },
    });

    const beto = res.participants.find((p) => p.participantId === "p2");
    assert.equal(beto?.totalDueCents, 0);
    assert.equal(beto?.discountExcessClampedCents, 200);
    assert.equal(res.roomGrandTotalCents, 800);
    assert.equal(res.sumParticipantDueCents, 1000);
    assert.equal(res.reconciliationDeltaCents, 0);
    assert.ok(res.diagnostics.some((d) => d.code === "DISCOUNT_EXCEEDED_PARTICIPANT_GROSS"));
  });

  it("rechaza errores estructurales: coma flotante en dinero, divisa inválida o cruce de salas", () => {
    const valid = makeComplexRoomInput();

    assert.throws(
      () =>
        calculateRoomBalance({
          ...valid,
          currency: "eur",
        }),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        calculateRoomBalance({
          ...valid,
          tickets: [
            {
              ...valid.tickets[0]!,
              products: [
                {
                  ...valid.tickets[0]!.products[0]!,
                  totalPriceCents: 1800.25,
                },
              ],
            },
          ],
        }),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        calculateRoomBalance({
          ...valid,
          manualExpenses: [
            {
              id: "bad-room-expense",
              roomId: "otra-sala",
              ticketId: null,
              concept: "Error",
              amountCents: 100,
              allocations: [{ participantId: "p-host", amountCents: 100 }],
            },
          ],
        }),
      FinancialDomainError,
    );

    // Unassigned item & unallocated equal concept diagnostics when zero active eligible remain
    const diagNoActive = calculateRoomBalance({
      roomId: "r-empty-recipients",
      currency: "EUR",
      participants: [
        {
          id: "p-left-only",
          roomId: "r-empty-recipients",
          kind: "registered",
          userId: "u1",
          role: "participant",
          status: "left",
          leftHandlingStrategy: "release_consumptions",
          displayName: "Ex",
          shortName: "Ex",
          colorToken: "rose",
          ticketParticipationScope: "all_existing_and_future",
          confirmationStatus: "confirmed",
        },
      ],
      tickets: [
        {
          ticket: {
            id: "t1",
            roomId: "r-empty-recipients",
            title: "Ticket sin activos",
            status: "active",
            ocrStatus: "none",
          },
          eligibleParticipants: [
            {
              ticketId: "t1",
              participantId: "p-left-only",
              isEligible: true,
              inclusionReason: "initial_scope",
            },
          ],
          products: [
            {
              id: "item-1",
              ticketId: "t1",
              name: "Pan",
              unitPriceCents: 300,
              quantity: 1,
              unitOfMeasure: "unit",
              lineDiscountCents: 0,
              totalPriceCents: 300,
              displayOrder: 0,
            },
          ],
          consumptions: [],
        },
      ],
      manualExpenses: [],
      additionalConcepts: [
        {
          id: "c-t1",
          roomId: "r-empty-recipients",
          ticketId: "t1",
          conceptType: "tip",
          label: "Propina ticket",
          inputMode: "fixed_amount",
          amountCents: 100,
          distributionMethod: "equal",
        },
        {
          id: "c-global",
          roomId: "r-empty-recipients",
          ticketId: null,
          conceptType: "other",
          label: "Envío global",
          inputMode: "fixed_amount",
          amountCents: 200,
          distributionMethod: "equal",
        },
      ],
      policy: {
        equalDistributionScope: "all_eligible_active",
        globalConceptPercentageOrder: "discount_then_tip",
      },
    });

    assert.equal(diagNoActive.unassignedItemsTotalCents, 300);
    assert.equal(diagNoActive.unallocatedConceptsTotalCents, 300);
    assert.equal(diagNoActive.reconciliationDeltaCents, 0);
    assert.ok(diagNoActive.diagnostics.some((d) => d.code === "UNASSIGNED_ITEM_CENTS"));
    assert.ok(diagNoActive.diagnostics.some((d) => d.code === "UNALLOCATED_CONCEPT_CENTS"));

    // Cross-room and schema validation edge errors
    assert.throws(
      () =>
        calculateRoomBalance({
          ...valid,
          participants: [valid.participants[0]!, { ...valid.participants[0]!, id: "p-host" }],
        }),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        calculateRoomBalance({
          ...valid,
          tickets: [
            {
              ...valid.tickets[0]!,
              ticket: { ...valid.tickets[0]!.ticket, roomId: "other-room" },
            },
          ],
        }),
      FinancialDomainError,
    );
  });
});
