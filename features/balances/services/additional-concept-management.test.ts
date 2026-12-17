import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  guestAdditionalConceptRpcListSchema,
  type UpsertAdditionalConceptInput,
} from "@/features/balances/schemas/concept-management.schema";
import {
  deleteAdditionalConceptService,
  upsertAdditionalConceptService,
  type AdditionalConceptServiceDeps,
} from "@/features/balances/services/additional-concept-service";
import {
  calculateRoomConceptsPreview,
  previewDraftConceptDistribution,
} from "@/features/balances/services/concept-preview";
import { calculateRoomBalance } from "@/features/balances/services/room-balance";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { buildTicketItemAllocationSummary } from "@/features/tickets/services/ticket-allocation-summary";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

const ROOM_ID = "11111111-1111-4111-8111-111111111111";
const TICKET_1_ID = "22222222-2222-4222-8222-222222222222";
const TICKET_2_ID = "22222222-2222-4222-8222-222222222223";
const P1_ID = "33333333-3333-4333-8333-333333333331";
const P2_ID = "33333333-3333-4333-8333-333333333332";
const P3_ID = "33333333-3333-4333-8333-333333333333";

function makeParticipant(id: string, displayName: string): RoomParticipantSummary {
  return {
    id,
    roomId: ROOM_ID,
    participantKind: "registered",
    userId: `u-${id.slice(-1)}`,
    guestIdentityId: null,
    role: id === P1_ID ? "host" : "participant",
    status: "active",
    displayName,
    shortName: displayName.slice(0, 4),
    initials: displayName.slice(0, 2).toUpperCase(),
    colorToken: "teal",
    avatarUrl: null,
    ticketParticipationScope: "all_existing_and_future",
    confirmationStatus: "confirmed",
    confirmedAt: "2026-12-17T10:00:00.000Z",
    leftHandlingStrategy: null,
    joinedAt: "2026-12-17T10:00:00.000Z",
    leftAt: null,
    isCurrentUser: id === P1_ID,
  };
}

function makeTicket(params: {
  id: string;
  title: string;
  pricesIncludeVat: boolean;
  eligibleIds?: string[];
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    totalPriceCents: number;
    consumptions: Array<{ participantId: string; quantity: number }>;
  }>;
  concepts?: TicketDetailSummary["concepts"];
}): TicketDetailSummary {
  const eligibleParticipantIds = params.eligibleIds ?? [P1_ID, P2_ID, P3_ID];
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
        eligibleParticipantIds,
      }),
    };
  });

  return {
    id: params.id,
    roomId: ROOM_ID,
    createdByParticipantId: P1_ID,
    title: params.title,
    merchantName: null,
    status: "active",
    hasPhoto: false,
    photoUrl: null,
    photoMimeType: null,
    photoSizeBytes: null,
    photoExpiresAt: null,
    ocrStatus: "none",
    pricesIncludeVat: params.pricesIncludeVat,
    itemsSubtotalCents: mappedItems.reduce((acc, i) => acc + i.totalPriceCents, 0),
    declaredTotalCents: null,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
    items: mappedItems,
    concepts: params.concepts ?? [],
    eligibleParticipantIds,
    latestOcrExtraction: null,
    revisions: [],
  };
}

function makeConcept(
  overrides: Partial<RoomAdditionalConceptDetail> &
    Pick<RoomAdditionalConceptDetail, "id" | "conceptType" | "label" | "distributionMethod">,
): RoomAdditionalConceptDetail {
  return {
    roomId: ROOM_ID,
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

function makeServiceDeps(): AdditionalConceptServiceDeps & {
  lastUpserted: UpsertAdditionalConceptInput | null;
} {
  const state = {
    lastUpserted: null as UpsertAdditionalConceptInput | null,
    getContext: async () => ({ internalUserId: "user-host-1" }),
    repo: {
      upsertAdditionalConcept: async (input: UpsertAdditionalConceptInput) => {
        state.lastUpserted = input;
        return input.conceptId ?? "44444444-4444-4444-8444-444444444444";
      },
      deleteAdditionalConcept: async () => undefined,
    },
  };
  return state;
}

describe("Fase 13 — Sistema completo de conceptos adicionales", () => {
  it("cubre reparto proporcional exacto (20€ + 30€ -> 4€ / 6€), igualitario con consumo 0, manual, fraccionados y céntimos residuales", () => {
    const participants = [
      makeParticipant(P1_ID, "Participante A"),
      makeParticipant(P2_ID, "Participante B"),
      makeParticipant(P3_ID, "Participante C (0 consumo)"),
    ];

    // Ticket 1: A consumes 20.00 EUR, B consumes 30.00 EUR (including fractional qty 1.5), C consumes 0 EUR
    const ticket1 = makeTicket({
      id: TICKET_1_ID,
      title: "Cena",
      pricesIncludeVat: true,
      items: [
        {
          id: "item-1",
          name: "Menú A",
          quantity: 1,
          totalPriceCents: 2000,
          consumptions: [{ participantId: P1_ID, quantity: 1 }],
        },
        {
          id: "item-2",
          name: "Ración fraccionada",
          quantity: 1.5,
          totalPriceCents: 3000,
          consumptions: [{ participantId: P2_ID, quantity: 1.5 }],
        },
      ],
    });

    const concepts: RoomAdditionalConceptDetail[] = [
      // Proportional concept: 10.00 EUR -> A gets 4.00 EUR, B gets 6.00 EUR, C gets 0
      makeConcept({
        id: "ac-prop",
        ticketId: TICKET_1_ID,
        conceptType: "other",
        label: "Servicio mesa",
        amountCents: 1000,
        distributionMethod: "proportional",
      }),
      // Equal concept with residual cents: 1.00 EUR across all 3 active participants (even C with 0 consumption!)
      makeConcept({
        id: "ac-equal-odd",
        ticketId: null,
        conceptType: "other",
        label: "Hielo y cubierto",
        amountCents: 100,
        distributionMethod: "equal",
      }),
      // Manual concept: 5.00 EUR split manually (A=3.50, B=1.50, C=0)
      makeConcept({
        id: "ac-manual",
        ticketId: null,
        conceptType: "tip",
        label: "Propina manual",
        amountCents: 500,
        distributionMethod: "manual",
        manualAllocations: [
          { participantId: P1_ID, amountCents: 350 },
          { participantId: P2_ID, amountCents: 150 },
        ],
      }),
    ];

    const preview = calculateRoomConceptsPreview({
      roomId: ROOM_ID,
      participants,
      tickets: [ticket1],
      concepts,
    });

    assert.equal(preview.roomItemsTotalCents, 5000);

    // Proportional: 20/50 * 1000 = 400; 30/50 * 1000 = 600
    const propBreakdown = preview.breakdownsByConceptId["ac-prop"];
    assert.equal(propBreakdown?.perParticipant[P1_ID]?.allocatedCents, 400);
    assert.equal(propBreakdown?.perParticipant[P2_ID]?.allocatedCents, 600);
    assert.equal(propBreakdown?.perParticipant[P3_ID], undefined);

    // Equal with residual cent Hamilton (100 / 3 = 34 + 33 + 33 = 100, includes zero-consumption P3!)
    const eqBreakdown = preview.breakdownsByConceptId["ac-equal-odd"];
    const eqShares = Object.values(eqBreakdown?.perParticipant ?? {});
    assert.equal(eqShares.length, 3);
    assert.equal(
      eqShares.reduce((s, row) => s + row.allocatedCents, 0),
      100,
    );
    assert.equal((eqBreakdown?.perParticipant[P3_ID]?.allocatedCents ?? 0) >= 33, true);

    // Manual exact preservation
    const manualBreakdown = preview.breakdownsByConceptId["ac-manual"];
    assert.equal(manualBreakdown?.perParticipant[P1_ID]?.allocatedCents, 350);
    assert.equal(manualBreakdown?.perParticipant[P2_ID]?.allocatedCents, 150);

    // Policy check: positive_net_consumption_only MUST remain rejected in calculateRoomBalance
    assert.throws(
      () =>
        calculateRoomBalance({
          roomId: ROOM_ID,
          currency: "EUR",
          participants: participants.map((p) => ({
            id: p.id,
            roomId: ROOM_ID,
            kind: p.participantKind,
            userId: p.userId,
            role: p.role,
            status: p.status,
            displayName: p.displayName,
            shortName: p.shortName,
            colorToken: p.colorToken,
            ticketParticipationScope: p.ticketParticipationScope,
            confirmationStatus: p.confirmationStatus,
          })),
          tickets: [],
          manualExpenses: [],
          additionalConcepts: [],
          policy: {
            equalDistributionScope: "positive_net_consumption_only",
            globalConceptPercentageOrder: "discount_then_tip",
          },
        }),
      /UNSUPPORTED_EQUAL_DISTRIBUTION_SCOPE|La política confirmada/,
    );
  });

  it("aplica discount_then_tip global (100€ - 10€ = 90€ base -> 10% = 9€, total 99€) y combina IVA multi-ticket separado", () => {
    const participants = [makeParticipant(P1_ID, "Ana"), makeParticipant(P2_ID, "Luis")];

    // Ticket 1: 60.00 EUR (items) with 10% VAT (6.00 EUR)
    const ticket1 = makeTicket({
      id: TICKET_1_ID,
      title: "Comida (IVA 10%)",
      pricesIncludeVat: false,
      items: [
        {
          id: "t1-i1",
          name: "Comida",
          quantity: 1,
          totalPriceCents: 6000,
          consumptions: [
            { participantId: P1_ID, quantity: 0.5 },
            { participantId: P2_ID, quantity: 0.5 },
          ],
        },
      ],
    });

    // Ticket 2: 40.00 EUR (items) with 21% VAT (8.40 EUR) -> separate VAT base!
    const ticket2 = makeTicket({
      id: TICKET_2_ID,
      title: "Bebidas (IVA 21%)",
      pricesIncludeVat: false,
      items: [
        {
          id: "t2-i1",
          name: "Bebidas",
          quantity: 1,
          totalPriceCents: 4000,
          consumptions: [{ participantId: P2_ID, quantity: 1 }],
        },
      ],
    });

    const concepts: RoomAdditionalConceptDetail[] = [
      // Distinct ticket VAT rates kept separate on their own ticket bases
      makeConcept({
        id: "t1-vat",
        ticketId: TICKET_1_ID,
        conceptType: "tax",
        label: "IVA (10%)",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 600,
        distributionMethod: "proportional",
      }),
      makeConcept({
        id: "t2-vat",
        ticketId: TICKET_2_ID,
        conceptType: "tax",
        label: "IVA (21%)",
        inputMode: "percentage",
        percentageValue: 21,
        amountCents: 840,
        distributionMethod: "proportional",
      }),
      // Global fixed discount 10.00 EUR on 100.00 EUR subtotal -> 90.00 EUR base
      makeConcept({
        id: "g-disc",
        ticketId: null,
        conceptType: "discount",
        label: "Descuento reserva",
        inputMode: "fixed_amount",
        amountCents: 1000,
        distributionMethod: "proportional",
      }),
      // Global percentage tip 10% AFTER global discount -> 9.00 EUR (900 cents)!
      makeConcept({
        id: "g-tip",
        ticketId: null,
        conceptType: "tip",
        label: "Propina camarero",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 900,
        distributionMethod: "proportional",
      }),
      // Fixed non-VAT tax (e.g. tasa turística) + fixed other expense
      makeConcept({
        id: "t1-tasa",
        ticketId: TICKET_1_ID,
        conceptType: "tax",
        label: "Tasa turística",
        inputMode: "fixed_amount",
        amountCents: 200,
        distributionMethod: "equal",
      }),
    ];

    const preview = calculateRoomConceptsPreview({
      roomId: ROOM_ID,
      participants,
      tickets: [ticket1, ticket2],
      concepts,
    });

    assert.equal(preview.roomItemsTotalCents, 10000);
    assert.equal(preview.globalDiscountsTotalCents, 1000);
    assert.equal(preview.globalSurchargeBaseCents, 9000);
    assert.equal(preview.globalTipsTotalCents, 900);
    assert.equal(preview.globalNetDeltaCents, -100); // -10.00 discount + 9.00 tip = -1.00 net
    assert.equal(preview.breakdownsByConceptId["t1-vat"]?.resolvedAmountCents, 600);
    assert.equal(preview.breakdownsByConceptId["t2-vat"]?.resolvedAmountCents, 840);
    assert.equal(preview.breakdownsByConceptId["g-tip"]?.resolvedAmountCents, 900);

    // Live draft preview of a 5% global discount before saving calculates against 100.00 EUR
    const draftPctDisc = previewDraftConceptDistribution({
      roomId: ROOM_ID,
      draftConceptId: null,
      ticketId: null,
      conceptType: "discount",
      label: "Cupón 5%",
      inputMode: "percentage",
      percentageValue: 5,
      amountCents: 0,
      distributionMethod: "proportional",
      manualAllocations: [],
      participants,
      tickets: [ticket1, ticket2],
      existingConcepts: [],
    });
    assert.equal(draftPctDisc.ok, true);
    if (draftPctDisc.ok) {
      assert.equal(draftPctDisc.percentageBaseCents, 10000);
      assert.equal(draftPctDisc.resolvedAmountCents, 500);
    }
  });

  it("valida permisos, bloqueos, manipulaciones de importe, modo manual y edición/borrado en servicios", async () => {
    // 1. Tampering: percentage concept ignores client amountCents and strips manualAllocations
    const deps = makeServiceDeps();
    const pctSaved = await upsertAdditionalConceptService(
      {
        roomId: ROOM_ID,
        ticketId: null,
        conceptType: "tip",
        label: "Propina 10%",
        inputMode: "percentage",
        percentageValue: 10,
        amountCents: 999999, // Tampered amount from client
        distributionMethod: "proportional",
      },
      deps,
    );
    assert.equal(pctSaved.ok, true);
    assert.equal(deps.lastUpserted?.amountCents, null);
    assert.deepEqual(deps.lastUpserted?.manualAllocations, []);

    // 2. Rejects manual + percentage combination
    const invalidManualPct = await upsertAdditionalConceptService(
      {
        roomId: ROOM_ID,
        ticketId: null,
        conceptType: "tip",
        label: "Propina",
        inputMode: "percentage",
        percentageValue: 10,
        distributionMethod: "manual",
        manualAllocations: [{ participantId: P1_ID, amountCents: 100 }],
      },
      deps,
    );
    assert.equal(invalidManualPct.ok, false);

    // 3. Rejects manual sum mismatch or individual exceeding total
    const invalidManualSum = await upsertAdditionalConceptService(
      {
        roomId: ROOM_ID,
        ticketId: null,
        conceptType: "other",
        label: "Cubierto",
        inputMode: "fixed_amount",
        amountCents: 500,
        distributionMethod: "manual",
        manualAllocations: [
          { participantId: P1_ID, amountCents: 300 },
          { participantId: P2_ID, amountCents: 100 },
        ],
      },
      deps,
    );
    assert.equal(invalidManualSum.ok, false);

    const exceedManual = await upsertAdditionalConceptService(
      {
        roomId: ROOM_ID,
        ticketId: null,
        conceptType: "other",
        label: "Cubierto",
        inputMode: "fixed_amount",
        amountCents: 500,
        distributionMethod: "manual",
        manualAllocations: [{ participantId: P1_ID, amountCents: 600 }],
      },
      deps,
    );
    assert.equal(exceedManual.ok, false);

    // 4. Editing existing concept passes conceptId cleanly
    const CONCEPT_ID = "55555555-5555-4555-8555-555555555555";
    const editOk = await upsertAdditionalConceptService(
      {
        roomId: ROOM_ID,
        conceptId: CONCEPT_ID,
        ticketId: TICKET_1_ID,
        conceptType: "other",
        label: "Envío editado",
        inputMode: "fixed_amount",
        amountCents: 400,
        distributionMethod: "manual",
        manualAllocations: [
          { participantId: P1_ID, amountCents: 250 },
          { participantId: P2_ID, amountCents: 150 },
        ],
      },
      deps,
    );
    assert.equal(editOk.ok, true);
    assert.equal(deps.lastUpserted?.conceptId, CONCEPT_ID);

    // 5. Unauthenticated blocked
    const noSession = await upsertAdditionalConceptService(
      {
        roomId: ROOM_ID,
        ticketId: null,
        conceptType: "other",
        label: "Extra",
        inputMode: "fixed_amount",
        amountCents: 100,
        distributionMethod: "equal",
      },
      { ...deps, getContext: async () => null },
    );
    assert.equal(noSession.ok, false);

    // 6. Maps SQL errors cleanly for locked rooms / non-hosts / VAT duplication
    const lockedErr = await deleteAdditionalConceptService(
      { roomId: ROOM_ID, conceptId: CONCEPT_ID },
      {
        ...deps,
        repo: {
          ...deps.repo,
          deleteAdditionalConcept: async () => {
            throw new RoomRepositoryError("Room is immutable");
          },
        },
      },
    );
    assert.equal(lockedErr.ok, false);
    if (!lockedErr.ok) {
      assert.match(lockedErr.error, /bloqueada o finalizada/);
    }

    const nonHostErr = await upsertAdditionalConceptService(
      {
        roomId: ROOM_ID,
        ticketId: null,
        conceptType: "tip",
        label: "Propina",
        inputMode: "fixed_amount",
        amountCents: 200,
        distributionMethod: "equal",
      },
      {
        ...deps,
        repo: {
          ...deps.repo,
          upsertAdditionalConcept: async () => {
            throw new RoomRepositoryError("Only room host can manage additional concepts");
          },
        },
      },
    );
    assert.equal(nonHostErr.ok, false);
    if (!nonHostErr.ok) {
      assert.match(nonHostErr.error, /Solo el anfitrión/);
    }

    // 7. Validates guest read RPC payload schema (global + published eligible ticket with manual allocations)
    const guestParsed = guestAdditionalConceptRpcListSchema.parse([
      {
        id: CONCEPT_ID,
        room_id: ROOM_ID,
        ticket_id: null,
        concept_type: "discount",
        label: "Descuento VIP",
        input_mode: "fixed_amount",
        percentage_value: null,
        amount_cents: 500,
        distribution_method: "manual",
        created_at: "2026-12-17T10:00:00.000Z",
        updated_at: "2026-12-17T10:00:00.000Z",
        manual_allocations: [
          { participant_id: P1_ID, amount_cents: 300 },
          { participant_id: P2_ID, amount_cents: 200 },
        ],
      },
    ]);
    assert.equal(guestParsed.length, 1);
    assert.equal(guestParsed[0]?.manual_allocations.length, 2);
  });
});
