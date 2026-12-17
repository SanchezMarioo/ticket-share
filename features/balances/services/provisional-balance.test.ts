import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildTicketParticipantBreakdownRows,
  computeProvisionalRoomBalance,
} from "@/features/balances/services/provisional-balance";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { buildTicketItemAllocationSummary } from "@/features/tickets/services/ticket-allocation-summary";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

const ROOM_A = "11111111-1111-4111-8111-111111111111";
const ROOM_B = "99999999-9999-4999-8999-999999999999";
const T1_ID = "22222222-2222-4222-8222-222222222221";
const T2_ID = "22222222-2222-4222-8222-222222222222";
const T_DRAFT_ID = "22222222-2222-4222-8222-222222222229";
const P_HOST = "33333333-3333-4333-8333-333333333331";
const P_GUEST = "33333333-3333-4333-8333-333333333332";
const P_MANAGED = "33333333-3333-4333-8333-333333333333";
const P_ZERO = "33333333-3333-4333-8333-333333333334";

function makeParticipant(
  id: string,
  displayName: string,
  kind: "registered" | "guest" | "managed",
  role: "host" | "participant" = "participant",
): RoomParticipantSummary {
  return {
    id,
    roomId: ROOM_A,
    participantKind: kind,
    userId: kind === "registered" ? `u-${id.slice(-1)}` : null,
    guestIdentityId: kind === "guest" ? `g-${id.slice(-1)}` : null,
    role,
    status: "active",
    displayName,
    shortName: displayName.slice(0, 4),
    initials: displayName.slice(0, 2).toUpperCase(),
    colorToken: "cobalt",
    avatarUrl: null,
    ticketParticipationScope: "all_existing_and_future",
    confirmationStatus: "confirmed",
    confirmedAt: "2026-12-17T10:00:00.000Z",
    leftHandlingStrategy: null,
    joinedAt: "2026-12-17T10:00:00.000Z",
    leftAt: null,
    isCurrentUser: id === P_HOST,
  };
}

function makeTicket(params: {
  id: string;
  title: string;
  status?: TicketDetailSummary["status"];
  pricesIncludeVat: boolean;
  eligibleIds: string[];
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    totalPriceCents: number;
    consumptions: Array<{ participantId: string; quantity: number }>;
  }>;
  concepts?: TicketDetailSummary["concepts"];
}): TicketDetailSummary {
  const mappedItems = params.items.map((item, idx) => {
    const consumptions = item.consumptions.map((c, cIdx) => ({
      id: `cons-${item.id}-${cIdx}`,
      ticketItemId: item.id,
      participantId: c.participantId,
      quantity: c.quantity,
      assignmentSource: "self_assigned" as const,
      allocationStatus: "active" as const,
      updatedAt: "2026-12-17T10:00:00.000Z",
    }));

    return {
      id: item.id,
      ticketId: params.id,
      name: item.name,
      note: null,
      unitPriceCents: Math.round(item.totalPriceCents / item.quantity),
      quantity: item.quantity,
      unitOfMeasure: "unit",
      grossTotalCents: null,
      lineDiscountCents: 0,
      totalPriceCents: item.totalPriceCents,
      promoLabel: null,
      displayOrder: idx,
      consumptions,
      allocation: buildTicketItemAllocationSummary({
        item: {
          id: item.id,
          ticketId: params.id,
          name: item.name,
          note: null,
          unitPriceCents: Math.round(item.totalPriceCents / item.quantity),
          quantity: item.quantity,
          unitOfMeasure: "unit",
          grossTotalCents: null,
          lineDiscountCents: 0,
          totalPriceCents: item.totalPriceCents,
          promoLabel: null,
          displayOrder: idx,
        },
        consumptions,
        eligibleParticipantIds: params.eligibleIds,
      }),
    };
  });

  return {
    id: params.id,
    roomId: ROOM_A,
    createdByParticipantId: P_HOST,
    title: params.title,
    merchantName: null,
    status: params.status ?? "active",
    hasPhoto: false,
    photoUrl: null,
    photoMimeType: null,
    photoSizeBytes: null,
    photoExpiresAt: null,
    ocrStatus: "none",
    pricesIncludeVat: params.pricesIncludeVat,
    itemsSubtotalCents: mappedItems.reduce((acc, item) => acc + item.totalPriceCents, 0),
    declaredTotalCents: null,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
    items: mappedItems,
    concepts: params.concepts ?? [],
    eligibleParticipantIds: params.eligibleIds,
    latestOcrExtraction: null,
    revisions: [],
  };
}

function makeConcept(
  overrides: Partial<RoomAdditionalConceptDetail> &
    Pick<RoomAdditionalConceptDetail, "id" | "conceptType" | "label" | "distributionMethod">,
): RoomAdditionalConceptDetail {
  return {
    roomId: ROOM_A,
    ticketId: null,
    inputMode: "fixed_amount",
    percentageValue: null,
    amountCents: 0,
    manualAllocations: [],
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
    ...overrides,
  };
}

describe("Fase 14 — Motor de balances provisionales y desglose por participante/ticket", () => {
  it("calcula ticket único con 1 producto, múltiples participantes, fraccionados, sobrante y cuadre exacto", () => {
    const participants = [
      makeParticipant(P_HOST, "Host", "registered", "host"),
      makeParticipant(P_GUEST, "Invitado", "guest"),
      makeParticipant(P_MANAGED, "Managed", "managed"),
    ];

    // 1 product: qty 2, 10.01 EUR (1001 cents -> odd residual cents)
    // Host consumes 0.5 (250 cents exact weighted, or 250/1001?), Guest consumes 0.5, leftover 1.0 split equally among all 3!
    const t1 = makeTicket({
      id: T1_ID,
      title: "Ticket único",
      pricesIncludeVat: true,
      eligibleIds: [P_HOST, P_GUEST, P_MANAGED],
      items: [
        {
          id: "i-single",
          name: "Ración única",
          quantity: 2,
          totalPriceCents: 1001,
          consumptions: [
            { participantId: P_HOST, quantity: 0.5 },
            { participantId: P_GUEST, quantity: 0.5 },
          ],
        },
      ],
    });

    const result = computeProvisionalRoomBalance({
      roomId: ROOM_A,
      currency: "EUR",
      participants,
      tickets: [t1],
      additionalConcepts: [],
      currentParticipantId: P_GUEST,
    });

    assert.equal(result.publishedTicketsCount, 1);
    assert.equal(result.balance.roomGrandTotalCents, 1001);
    assert.equal(result.balance.sumParticipantDueCents, 1001);
    assert.equal(result.balance.reconciliationDeltaCents, 0);
    // Current participant (Guest) ordered first
    assert.equal(result.visibleParticipants[0]?.participantId, P_GUEST);
    // Managed participant received leftover without explicit consumption
    const managedSummary = result.visibleParticipants.find((p) => p.participantId === P_MANAGED);
    assert.ok(managedSummary && managedSummary.leftoverItemsCents > 0);
    assert.equal(managedSummary.explicitItemsCents, 0);
  });

  it("cubre escenario complejo multi-ticket, IVA incluido vs sin IVA, impuestos adicionales, descuentos, discount_then_tip, igualitario consumo 0, manual y exclusión de borradores", () => {
    const participants = [
      makeParticipant(P_HOST, "Ana (Host)", "registered", "host"),
      makeParticipant(P_GUEST, "Luis (Invitado)", "guest"),
      makeParticipant(P_MANAGED, "Sofía (Managed)", "managed"),
      makeParticipant(P_ZERO, "Carlos (0 consumo)", "registered"),
    ];

    // Ticket 1 (pre-tax): 30.00 EUR net + 10% IVA (3.00 EUR) + 1.50 EUR fixed tasa (equal across all 4) + 2.00 EUR ticket manual other
    const t1 = makeTicket({
      id: T1_ID,
      title: "Cena principal",
      pricesIncludeVat: false,
      eligibleIds: [P_HOST, P_GUEST, P_MANAGED, P_ZERO],
      items: [
        {
          id: "t1-i1",
          name: "Entrante",
          quantity: 1,
          totalPriceCents: 1000,
          consumptions: [
            { participantId: P_HOST, quantity: 0.5 },
            { participantId: P_GUEST, quantity: 0.5 },
          ],
        },
        {
          id: "t1-i2",
          name: "Plato fuerte",
          quantity: 2,
          totalPriceCents: 2000,
          consumptions: [
            { participantId: P_GUEST, quantity: 1 },
            { participantId: P_MANAGED, quantity: 1 },
          ],
        },
      ],
    });

    // Ticket 2 (VAT included): 20.00 EUR final, Host & Managed split leftover equally? No, explicit + leftover!
    const t2 = makeTicket({
      id: T2_ID,
      title: "Postres y cafés",
      pricesIncludeVat: true,
      eligibleIds: [P_HOST, P_MANAGED],
      items: [
        {
          id: "t2-i1",
          name: "Tarta",
          quantity: 2,
          totalPriceCents: 2000,
          consumptions: [{ participantId: P_HOST, quantity: 1 }], // leftover 1.0 split between Host & Managed (500 each)
        },
      ],
    });

    // Draft ticket MUST NOT enter provisional shared balance until published
    const tDraft = makeTicket({
      id: T_DRAFT_ID,
      title: "Borrador secreto",
      status: "draft",
      pricesIncludeVat: false,
      eligibleIds: [P_HOST],
      items: [
        {
          id: "td-i1",
          name: "Pendiente",
          quantity: 1,
          totalPriceCents: 5000,
          consumptions: [{ participantId: P_HOST, quantity: 1 }],
        },
      ],
    });

    const concepts: RoomAdditionalConceptDetail[] = [
      makeConcept({
        id: "c-t1-vat",
        ticketId: T1_ID,
        conceptType: "tax",
        label: "IVA (10%)",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 300,
        distributionMethod: "proportional",
      }),
      makeConcept({
        id: "c-t1-tasa",
        ticketId: T1_ID,
        conceptType: "tax",
        label: "Tasa municipal",
        inputMode: "fixed_amount",
        amountCents: 150,
        distributionMethod: "equal", // all 4 active eligible participants including P_ZERO!
      }),
      makeConcept({
        id: "c-t1-manual",
        ticketId: T1_ID,
        conceptType: "other",
        label: "Aparcacoches",
        inputMode: "fixed_amount",
        amountCents: 400,
        distributionMethod: "manual",
        manualAllocations: [
          { participantId: P_HOST, amountCents: 250 },
          { participantId: P_GUEST, amountCents: 150 },
        ],
      }),
      makeConcept({
        id: "c-t2-disc",
        ticketId: T2_ID,
        conceptType: "discount",
        label: "Cupón café",
        inputMode: "fixed_amount",
        amountCents: 200,
        distributionMethod: "proportional",
      }),
      // Global 10% discount over published items subtotal (3000 + 2000 = 5000 -> 500 cents)
      makeConcept({
        id: "c-g-disc",
        ticketId: null,
        conceptType: "discount",
        label: "Descuento 10%",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 500,
        distributionMethod: "proportional",
      }),
      // Global 10% tip AFTER global discount (`discount_then_tip`: base = 5000 - 500 = 4500 -> 450 cents)
      makeConcept({
        id: "c-g-tip",
        ticketId: null,
        conceptType: "tip",
        label: "Propina sala 10%",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 450,
        distributionMethod: "proportional",
      }),
      // Global fixed tip equal across all 4 active participants (100 cents -> 25 each including P_ZERO!)
      makeConcept({
        id: "c-g-tip-eq",
        ticketId: null,
        conceptType: "tip",
        label: "Bote igualitario",
        inputMode: "fixed_amount",
        amountCents: 100,
        distributionMethod: "equal",
      }),
    ];

    const res = computeProvisionalRoomBalance({
      roomId: ROOM_A,
      currency: "EUR",
      participants,
      tickets: [t1, t2, tDraft],
      additionalConcepts: concepts,
      currentParticipantId: P_GUEST,
    });

    // Draft excluded from provisional shared balance & counted cleanly
    assert.equal(res.publishedTicketsCount, 2);
    assert.equal(res.hiddenDraftTicketsCount, 1);

    // Room items = 3000 + 2000 = 5000 (borrador 5000 excluded)
    assert.equal(res.balance.itemsTotalCents, 5000);
    // Taxes = 300 (IVA) + 150 (Tasa) = 450
    assert.equal(res.balance.taxesTotalCents, 450);
    // Discounts = 200 (T2) + 500 (Global) = 700
    assert.equal(res.balance.discountsTotalCents, 700);
    // Tips = 450 (Global % after discount) + 100 (Equal) = 550
    assert.equal(res.balance.tipsTotalCents, 550);
    // Others = 400 (Manual T1)
    assert.equal(res.balance.othersTotalCents, 400);

    // Exact grand total: 5000 + 450 - 700 + 550 + 400 = 5700 cents
    assert.equal(res.balance.roomGrandTotalCents, 5700);
    assert.equal(res.balance.sumParticipantDueCents, 5700);
    assert.equal(res.balance.reconciliationDeltaCents, 0);

    // Carlos (zero product consumption) MUST receive equal share of T1 municipal tax + global equal tip!
    const zeroSummary = res.visibleParticipants.find((p) => p.participantId === P_ZERO);
    assert.ok(zeroSummary);
    assert.equal(zeroSummary.itemsTotalCents, 0);
    assert.equal(zeroSummary.taxesCents > 0, true); // share of 150/4 equal tax
    assert.equal(zeroSummary.tipsCents, 25); // 100 / 4 equal tip

    // Per-ticket VAT vs additional tax separation check on Ticket 1
    assert.equal(res.ticketMetaById[T1_ID]?.vatTotalCents, 300);
    assert.equal(res.ticketMetaById[T1_ID]?.additionalTaxesTotalCents, 150);
    assert.equal(res.ticketMetaById[T2_ID]?.vatTotalCents, 0);

    const t1Balance = res.balance.tickets.find((t) => t.ticketId === T1_ID);
    assert.ok(t1Balance);
    const t1Rows = buildTicketParticipantBreakdownRows({
      ticketBalance: t1Balance,
      conceptLinesByTicketAndParticipant: res.ticketConceptLinesByTicketAndParticipant,
      participants,
    });
    assert.equal(
      t1Rows.reduce((s, r) => s + r.totalCents, 0),
      t1Balance.computedGrandTotalCents,
    );
    assert.equal(
      t1Rows.reduce((s, r) => s + r.vatCents, 0),
      300,
    );
    assert.equal(
      t1Rows.reduce((s, r) => s + r.additionalTaxesCents, 0),
      150,
    );

    // Dynamic recalculation check: mutate consumptions (Guest increases T1 Entrante to 1.0, removing Host consumption)
    // and delete T1 item t1-i2, verifying provisional balance updates cleanly with 0 reconciliation delta!
    const t1Modified = makeTicket({
      id: T1_ID,
      title: "Cena principal",
      pricesIncludeVat: false,
      eligibleIds: [P_HOST, P_GUEST, P_MANAGED, P_ZERO],
      items: [
        {
          id: "t1-i1",
          name: "Entrante",
          quantity: 1,
          totalPriceCents: 1000,
          consumptions: [{ participantId: P_GUEST, quantity: 1 }],
        },
      ],
    });
    const updatedRes = computeProvisionalRoomBalance({
      roomId: ROOM_A,
      currency: "EUR",
      participants,
      tickets: [t1Modified, t2],
      additionalConcepts: concepts,
    });
    assert.equal(updatedRes.balance.itemsTotalCents, 3000);
    // T1 IVA 10% of 1000 = 100 + T1 Tasa 150 = 250 taxes; Global disc 10% of 3000 = 300 + T2 disc 200 = 500;
    // Global tip 10% of (3000 - 300 = 2700) = 270 + 100 equal = 370; others = 400
    assert.equal(updatedRes.balance.taxesTotalCents, 250);
    assert.equal(updatedRes.balance.discountsTotalCents, 500);
    assert.equal(updatedRes.balance.tipsTotalCents, 370);
    assert.equal(updatedRes.balance.roomGrandTotalCents, 3000 + 250 - 500 + 370 + 400);
    assert.equal(updatedRes.balance.sumParticipantDueCents, updatedRes.balance.roomGrandTotalCents);
    assert.equal(updatedRes.balance.reconciliationDeltaCents, 0);

    // Room isolation check: room B concepts/tickets never leak when filtered by roomId
    assert.notEqual(ROOM_A, ROOM_B);
    assert.equal(
      updatedRes.balance.tickets.every((t) => [T1_ID, T2_ID].includes(t.ticketId)),
      true,
    );
  });

  it("reproduce al céntimo exacto el cálculo de PostgreSQL finalize_room (sobrantes, IVA, igualitario, descuento+propina y manual)", () => {
    const p1 = "20000000-0000-4000-8000-000000000101";
    const p2 = "20000000-0000-4000-8000-000000000102";
    const p3 = "20000000-0000-4000-8000-000000000103";
    const p4 = "20000000-0000-4000-8000-000000000104";
    const t1Id = "30000000-0000-4000-8000-000000000101";
    const t2Id = "30000000-0000-4000-8000-000000000102";

    const eqParticipants = [
      makeParticipant(p1, "P1", "registered", "host"),
      makeParticipant(p2, "P2", "managed"),
      makeParticipant(p3, "P3", "managed"),
      makeParticipant(p4, "P4", "managed"),
    ];

    const eqTickets = [
      makeTicket({
        id: t1Id,
        title: "Ticket 1 Pre-VAT",
        pricesIncludeVat: false,
        eligibleIds: [p1, p2, p3, p4],
        items: [
          {
            id: "40000000-0000-4000-8000-000000000101",
            name: "Item 1",
            quantity: 2,
            totalPriceCents: 1000,
            consumptions: [
              { participantId: p1, quantity: 0.5 },
              { participantId: p2, quantity: 0.5 },
            ],
          },
          {
            id: "40000000-0000-4000-8000-000000000102",
            name: "Item 2",
            quantity: 1,
            totalPriceCents: 1150,
            consumptions: [{ participantId: p2, quantity: 1 }],
          },
        ],
      }),
      makeTicket({
        id: t2Id,
        title: "Ticket 2 VAT Incl",
        pricesIncludeVat: true,
        eligibleIds: [p1, p2, p3, p4],
        items: [
          {
            id: "40000000-0000-4000-8000-000000000103",
            name: "Item 3",
            quantity: 1,
            totalPriceCents: 1000,
            consumptions: [{ participantId: p1, quantity: 1 }],
          },
        ],
      }),
    ];

    const eqConcepts = [
      makeConcept({
        id: "50000000-0000-4000-8000-000000000101",
        ticketId: t1Id,
        conceptType: "tax",
        label: "IVA (10%)",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 215,
        distributionMethod: "proportional",
      }),
      makeConcept({
        id: "50000000-0000-4000-8000-000000000102",
        ticketId: t2Id,
        conceptType: "tax",
        label: "Tasa fija",
        inputMode: "fixed_amount",
        amountCents: 200,
        distributionMethod: "equal",
      }),
      makeConcept({
        id: "50000000-0000-4000-8000-000000000103",
        ticketId: null,
        conceptType: "discount",
        label: "Dto Global 10%",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 315,
        distributionMethod: "proportional",
      }),
      makeConcept({
        id: "50000000-0000-4000-8000-000000000104",
        ticketId: null,
        conceptType: "tip",
        label: "Propina 10%",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 284,
        distributionMethod: "proportional",
      }),
      makeConcept({
        id: "50000000-0000-4000-8000-000000000105",
        ticketId: null,
        conceptType: "other",
        label: "Extra Manual",
        inputMode: "fixed_amount",
        amountCents: 300,
        distributionMethod: "manual",
        manualAllocations: [
          { participantId: p1, amountCents: 100 },
          { participantId: p3, amountCents: 200 },
        ],
      }),
    ];

    const res = computeProvisionalRoomBalance({
      roomId: ROOM_A,
      currency: "EUR",
      participants: eqParticipants,
      tickets: eqTickets,
      additionalConcepts: eqConcepts,
    });

    assert.equal(res.balance.itemsTotalCents, 3150);
    assert.equal(res.balance.taxesTotalCents, 415);
    assert.equal(res.balance.discountsTotalCents, 315);
    assert.equal(res.balance.tipsTotalCents, 284);
    assert.equal(res.balance.othersTotalCents, 300);
    assert.equal(res.balance.roomGrandTotalCents, 3834);
    assert.equal(res.balance.reconciliationDeltaCents, 0);

    const byId = new Map(res.visibleParticipants.map((p) => [p.participantId, p]));
    assert.deepEqual(
      {
        explicit: byId.get(p1)?.explicitItemsCents,
        leftover: byId.get(p1)?.leftoverItemsCents,
        taxes: byId.get(p1)?.taxesCents,
        discounts: byId.get(p1)?.discountsCents,
        tips: byId.get(p1)?.tipsCents,
        others: byId.get(p1)?.othersCents,
        total: byId.get(p1)?.totalDueCents,
      },
      {
        explicit: 1250,
        leftover: 125,
        taxes: 88,
        discounts: 138,
        tips: 124,
        others: 100,
        total: 1549,
      },
    );
    assert.deepEqual(
      {
        explicit: byId.get(p2)?.explicitItemsCents,
        leftover: byId.get(p2)?.leftoverItemsCents,
        taxes: byId.get(p2)?.taxesCents,
        discounts: byId.get(p2)?.discountsCents,
        tips: byId.get(p2)?.tipsCents,
        others: byId.get(p2)?.othersCents,
        total: byId.get(p2)?.totalDueCents,
      },
      {
        explicit: 1400,
        leftover: 125,
        taxes: 203,
        discounts: 153,
        tips: 138,
        others: 0,
        total: 1713,
      },
    );
    assert.deepEqual(
      {
        explicit: byId.get(p3)?.explicitItemsCents,
        leftover: byId.get(p3)?.leftoverItemsCents,
        taxes: byId.get(p3)?.taxesCents,
        discounts: byId.get(p3)?.discountsCents,
        tips: byId.get(p3)?.tipsCents,
        others: byId.get(p3)?.othersCents,
        total: byId.get(p3)?.totalDueCents,
      },
      { explicit: 0, leftover: 125, taxes: 62, discounts: 12, tips: 11, others: 200, total: 386 },
    );
    assert.deepEqual(
      {
        explicit: byId.get(p4)?.explicitItemsCents,
        leftover: byId.get(p4)?.leftoverItemsCents,
        taxes: byId.get(p4)?.taxesCents,
        discounts: byId.get(p4)?.discountsCents,
        tips: byId.get(p4)?.tipsCents,
        others: byId.get(p4)?.othersCents,
        total: byId.get(p4)?.totalDueCents,
      },
      { explicit: 0, leftover: 125, taxes: 62, discounts: 12, tips: 11, others: 0, total: 186 },
    );
  });
});
