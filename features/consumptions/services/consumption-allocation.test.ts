import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { itemConsumptionEntrySchema } from "@/features/consumptions/schemas/consumption.schema";
import {
  canAssignConsumptionQuantity,
  evaluateItemConsumptionState,
  planParticipantExit,
} from "@/features/consumptions/services/consumption-allocation";
import type { ItemConsumptionEntry } from "@/features/consumptions/types/consumption";
import type { ProductLineItem } from "@/features/products/types/product";

function makeItem(overrides: Partial<ProductLineItem> = {}): ProductLineItem {
  return {
    id: "item-1",
    ticketId: "tkt-1",
    name: "Croquetas",
    unitPriceCents: 400,
    quantity: 3,
    unitOfMeasure: "unit",
    lineDiscountCents: 0,
    totalPriceCents: 1200,
    displayOrder: 0,
    ...overrides,
  };
}

function makeConsumption(overrides: Partial<ItemConsumptionEntry> = {}): ItemConsumptionEntry {
  return {
    id: "cons-1",
    ticketItemId: "item-1",
    ticketId: "tkt-1",
    participantId: "p-1",
    quantity: 1,
    source: "self_assigned",
    status: "active",
    ...overrides,
  };
}

describe("Consumos por participante y estado de sobrantes (Grupos 1 y 2)", () => {
  it("permite que un participante consuma un producto completo", () => {
    const product = makeItem({ quantity: 2, totalPriceCents: 800 });
    const state = evaluateItemConsumptionState({
      product,
      consumptions: [makeConsumption({ participantId: "p-1", quantity: 2 })],
      eligibleParticipantIds: new Set(["p-1", "p-2"]),
      activeEligibleParticipantIds: ["p-1", "p-2"],
    });

    assert.equal(state.errors.length, 0);
    assert.equal(state.explicitAssignedQuantity, 2);
    assert.equal(state.leftoverQuantity, 0);
  });

  it("soporta compartición con cantidades fraccionarias 0.25, 0.5, 1.25 y 1.5", () => {
    const product = makeItem({ quantity: 3.5, totalPriceCents: 1400 });
    const state = evaluateItemConsumptionState({
      product,
      consumptions: [
        makeConsumption({ id: "c1", participantId: "p-1", quantity: 0.25 }),
        makeConsumption({ id: "c2", participantId: "p-2", quantity: 0.5 }),
        makeConsumption({ id: "c3", participantId: "p-3", quantity: 1.25 }),
        makeConsumption({ id: "c4", participantId: "p-4", quantity: 1.5 }),
      ],
      eligibleParticipantIds: new Set(["p-1", "p-2", "p-3", "p-4"]),
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3", "p-4"],
    });

    assert.equal(state.errors.length, 0);
    assert.equal(state.explicitAssignedQuantity, 3.5);
    assert.equal(state.leftoverQuantity, 0);
  });

  it("calcula el sobrante exacto en producto parcialmente asignado y producto sin asignar", () => {
    const product = makeItem({ quantity: 2, totalPriceCents: 1000 });

    const partial = evaluateItemConsumptionState({
      product,
      consumptions: [makeConsumption({ id: "c1", participantId: "p-1", quantity: 0.5 })],
      eligibleParticipantIds: new Set(["p-1", "p-2", "p-3"]),
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3"],
    });
    assert.equal(partial.errors.length, 0);
    assert.equal(partial.explicitAssignedQuantity, 0.5);
    assert.equal(partial.leftoverQuantity, 1.5);
    assert.deepEqual(partial.leftoverRecipientIds, ["p-1", "p-2", "p-3"]);

    const unassigned = evaluateItemConsumptionState({
      product,
      consumptions: [],
      eligibleParticipantIds: new Set(["p-1", "p-2"]),
      activeEligibleParticipantIds: ["p-1", "p-2"],
    });
    assert.equal(unassigned.errors.length, 0);
    assert.equal(unassigned.explicitAssignedQuantity, 0);
    assert.equal(unassigned.leftoverQuantity, 2);
  });

  it("rechaza sobreasignación tanto en canAssignConsumptionQuantity como en evaluateItemConsumptionState", () => {
    const product = makeItem({ quantity: 1, totalPriceCents: 500 });
    const existing = [makeConsumption({ id: "c1", participantId: "p-1", quantity: 0.75 })];

    const check = canAssignConsumptionQuantity(1, existing, "p-2", 0.5);
    assert.equal(check.allowed, false);
    assert.equal(check.remainingAfterUpdate, 0);

    const exactFit = canAssignConsumptionQuantity(1, existing, "p-2", 0.25);
    assert.equal(exactFit.allowed, true);
    assert.equal(exactFit.remainingAfterUpdate, 0);

    const overState = evaluateItemConsumptionState({
      product,
      consumptions: [
        ...existing,
        makeConsumption({ id: "c2", participantId: "p-2", quantity: 0.5 }),
      ],
      eligibleParticipantIds: new Set(["p-1", "p-2"]),
      activeEligibleParticipantIds: ["p-1", "p-2"],
    });
    assert.equal(overState.errors[0]?.code, "OVER_ALLOCATED");
  });

  it("rechaza cantidades consumidas negativas o nulas en validación de dominio y esquema Zod", () => {
    const checkNegative = canAssignConsumptionQuantity(2, [], "p-1", -0.5);
    assert.equal(checkNegative.allowed, false);
    assert.equal(checkNegative.remainingAfterUpdate, 2);

    const clearToZero = canAssignConsumptionQuantity(
      2,
      [makeConsumption({ quantity: 1 })],
      "p-1",
      0,
    );
    assert.equal(clearToZero.allowed, true);
    assert.equal(clearToZero.remainingAfterUpdate, 2);

    const stateNegative = evaluateItemConsumptionState({
      product: makeItem({ quantity: 2 }),
      consumptions: [makeConsumption({ participantId: "p-1", quantity: -0.25 })],
      eligibleParticipantIds: new Set(["p-1"]),
      activeEligibleParticipantIds: ["p-1"],
    });
    assert.equal(stateNegative.errors[0]?.code, "INVALID_QUANTITY");

    const zodNeg = itemConsumptionEntrySchema.safeParse(makeConsumption({ quantity: -1 }));
    const zodZero = itemConsumptionEntrySchema.safeParse(makeConsumption({ quantity: 0 }));
    assert.equal(zodNeg.success, false);
    assert.equal(zodZero.success, false);
  });

  it("rechaza participantes no elegibles para el ticket, duplicados o cruces de ticket/producto", () => {
    const product = makeItem();

    const ineligible = evaluateItemConsumptionState({
      product,
      consumptions: [makeConsumption({ participantId: "p-future-excluded", quantity: 1 })],
      eligibleParticipantIds: new Set(["p-1"]),
      activeEligibleParticipantIds: ["p-1"],
    });
    assert.equal(ineligible.errors[0]?.code, "INELIGIBLE_PARTICIPANT");

    const duplicate = evaluateItemConsumptionState({
      product,
      consumptions: [
        makeConsumption({ id: "c1", participantId: "p-1", quantity: 0.5 }),
        makeConsumption({ id: "c2", participantId: "p-1", quantity: 0.5 }),
      ],
      eligibleParticipantIds: new Set(["p-1"]),
      activeEligibleParticipantIds: ["p-1"],
    });
    assert.equal(duplicate.errors[0]?.code, "MISMATCHED_PRODUCT_OR_TICKET");

    const wrongTicket = evaluateItemConsumptionState({
      product,
      consumptions: [makeConsumption({ ticketId: "tkt-otro", participantId: "p-1" })],
      eligibleParticipantIds: new Set(["p-1"]),
      activeEligibleParticipantIds: ["p-1"],
    });
    assert.equal(wrongTicket.errors[0]?.code, "MISMATCHED_PRODUCT_OR_TICKET");
  });

  it("planifica la salida de un participante respetando políticas configurables de gastos manuales", () => {
    const consumptions = [
      makeConsumption({ id: "c1", participantId: "p-saliente", quantity: 1.5 }),
      makeConsumption({ id: "c2", participantId: "p-activo", quantity: 0.5 }),
    ];

    const frozenPlan = planParticipantExit({
      participantId: "p-saliente",
      strategy: "keep_consumptions",
      participantConsumptions: consumptions,
      hasManualExpenseAllocations: true,
      policy: { manualExpensesOnRelease: "require_manual_reassignment" },
    });
    assert.deepEqual(frozenPlan.frozenConsumptionIds, ["c1"]);
    assert.equal(frozenPlan.updatedConsumptions[0]?.status, "frozen");
    assert.equal(frozenPlan.requiresManualExpenseReassignment, false);

    const releasePreserve = planParticipantExit({
      participantId: "p-saliente",
      strategy: "release_consumptions",
      participantConsumptions: consumptions,
      hasManualExpenseAllocations: true,
      policy: { manualExpensesOnRelease: "preserve_manual_allocations" },
    });
    assert.deepEqual(releasePreserve.releasedConsumptionIds, ["c1"]);
    assert.equal(releasePreserve.preservesManualExpenseAllocations, true);
    assert.equal(releasePreserve.requiresManualExpenseReassignment, false);

    const redistributeReassign = planParticipantExit({
      participantId: "p-saliente",
      strategy: "redistribute_remaining",
      participantConsumptions: consumptions,
      hasManualExpenseAllocations: true,
      policy: { manualExpensesOnRelease: "require_manual_reassignment" },
    });
    assert.deepEqual(redistributeReassign.releasedConsumptionIds, ["c1"]);
    assert.equal(redistributeReassign.preservesManualExpenseAllocations, false);
    assert.equal(redistributeReassign.requiresManualExpenseReassignment, true);
  });
});
