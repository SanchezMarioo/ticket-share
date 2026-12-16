import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aggregateManualExpenses,
  resolveAdditionalConceptGroup,
} from "@/features/balances/services/additional-concepts";
import {
  FinancialDomainError,
  calculateProductItemAllocation,
  computePercentageAmountCents,
} from "@/features/balances/services/amount-calculator";
import { distributeAdditionalConcept } from "@/features/balances/services/distribution-methods";
import type {
  AdditionalConceptInput,
  ManualExpenseInput,
} from "@/features/balances/types/financial";
import type { ItemConsumptionEntry } from "@/features/consumptions/types/consumption";
import type { ProductLineItem } from "@/features/products/types/product";

function makeProduct(overrides: Partial<ProductLineItem> = {}): ProductLineItem {
  return {
    id: "prod-1",
    ticketId: "tkt-1",
    name: "Plato compartido",
    unitPriceCents: 1000,
    quantity: 3,
    unitOfMeasure: "unit",
    lineDiscountCents: 0,
    totalPriceCents: 3000,
    displayOrder: 0,
    ...overrides,
  };
}

function makeConsumption(overrides: Partial<ItemConsumptionEntry> = {}): ItemConsumptionEntry {
  return {
    id: "c-1",
    ticketItemId: "prod-1",
    ticketId: "tkt-1",
    participantId: "p-1",
    quantity: 1,
    source: "self_assigned",
    status: "active",
    ...overrides,
  };
}

describe("Distribución de sobrantes, porcentajes y conceptos adicionales (Grupos 2, 3 y 5)", () => {
  it("reparte sobrantes solo por la cantidad restante sin duplicar consumos previos", () => {
    // 2 units total = 1000 cents.
    // p-1 eats 1.25 explicit, p-2 eats 0.25 explicit -> 1.50 assigned = 750 cents.
    // Remaining 0.50 = 250 cents split equally across 3 active eligible (p-1, p-2, p-3):
    // 250 / 3 = 83 each + 1 extra cent to p-1 -> p-1=84, p-2=83, p-3=83.
    // Total: p-1 = 625 + 84 = 709, p-2 = 125 + 83 = 208, p-3 = 0 + 83 = 83 -> Sum = 1000!
    const product = makeProduct({
      quantity: 2,
      unitPriceCents: 500,
      totalPriceCents: 1000,
    });

    const result = calculateProductItemAllocation({
      product,
      consumptions: [
        makeConsumption({ id: "c1", participantId: "p-1", quantity: 1.25 }),
        makeConsumption({ id: "c2", participantId: "p-2", quantity: 0.25 }),
      ],
      eligibleParticipantIds: new Set(["p-1", "p-2", "p-3", "p-4-ineligible"]),
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3"],
    });

    assert.equal(result.explicitPoolCents, 750);
    assert.equal(result.leftoverPoolCents, 250);
    assert.equal(result.unassignedCents, 0);
    assert.equal(result.explicitAssignedQuantity, 1.5);
    assert.equal(result.leftoverQuantity, 0.5);

    assert.equal(result.participantCharges["p-1"]?.explicitCents, 625);
    assert.equal(result.participantCharges["p-1"]?.leftoverCents, 84);
    assert.equal(result.participantCharges["p-1"]?.totalCents, 709);

    assert.equal(result.participantCharges["p-2"]?.explicitCents, 125);
    assert.equal(result.participantCharges["p-2"]?.leftoverCents, 83);
    assert.equal(result.participantCharges["p-2"]?.totalCents, 208);

    assert.equal(result.participantCharges["p-3"]?.explicitCents, 0);
    assert.equal(result.participantCharges["p-3"]?.leftoverCents, 83);
    assert.equal(result.participantCharges["p-4-ineligible"], undefined);

    const totalChargeSum = Object.values(result.participantCharges).reduce(
      (sum, row) => sum + row.totalCents,
      0,
    );
    assert.equal(totalChargeSum, 1000);
  });

  it("distribuye un producto sin consumos explícitos totalmente entre elegibles y maneja producto completo", () => {
    const unassigned = calculateProductItemAllocation({
      product: makeProduct({ quantity: 1, totalPriceCents: 100 }),
      consumptions: [],
      eligibleParticipantIds: new Set(["p-1", "p-2", "p-3"]),
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3"],
    });
    assert.equal(unassigned.explicitPoolCents, 0);
    assert.equal(unassigned.leftoverPoolCents, 100);
    assert.equal(unassigned.participantCharges["p-1"]?.totalCents, 34);
    assert.equal(unassigned.participantCharges["p-2"]?.totalCents, 33);
    assert.equal(unassigned.participantCharges["p-3"]?.totalCents, 33);

    const fullAssigned = calculateProductItemAllocation({
      product: makeProduct({ quantity: 2, totalPriceCents: 1000 }),
      consumptions: [
        makeConsumption({ id: "c1", participantId: "p-1", quantity: 1.5 }),
        makeConsumption({ id: "c2", participantId: "p-2", quantity: 0.5 }),
      ],
      eligibleParticipantIds: new Set(["p-1", "p-2", "p-3"]),
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3"],
    });
    assert.equal(fullAssigned.explicitPoolCents, 1000);
    assert.equal(fullAssigned.leftoverPoolCents, 0);
    assert.equal(fullAssigned.participantCharges["p-1"]?.totalCents, 750);
    assert.equal(fullAssigned.participantCharges["p-2"]?.totalCents, 250);
    assert.equal(fullAssigned.participantCharges["p-3"], undefined);
  });

  it("marca unassignedCents cuando no hay participantes activos elegibles para absorber sobrante", () => {
    const noActiveRecipients = calculateProductItemAllocation({
      product: makeProduct({ quantity: 1, totalPriceCents: 450 }),
      consumptions: [],
      eligibleParticipantIds: new Set(["p-left"]),
      activeEligibleParticipantIds: [],
    });
    assert.equal(noActiveRecipients.unassignedCents, 450);
  });

  it("calcula porcentajes exactos con BigInt half-up y valida errores", () => {
    assert.equal(computePercentageAmountCents(9000, 10), 900);
    assert.equal(computePercentageAmountCents(105, 10), 11);
    assert.equal(computePercentageAmountCents(10000, 21), 2100);
    assert.equal(computePercentageAmountCents(0, 15.5), 0);

    assert.throws(() => computePercentageAmountCents(-100, 10), FinancialDomainError);
    assert.throws(() => computePercentageAmountCents(100, 101), FinancialDomainError);
  });

  it("distribuye conceptos adicionales en modo proporcional, igualitario (ambas políticas) y manual", () => {
    const baseSubtotals = { "p-1": 600, "p-2": 300, "p-3": 0 };

    const proportionalTax: AdditionalConceptInput = {
      id: "ac-tax",
      roomId: "r-1",
      ticketId: "tkt-1",
      conceptType: "tax",
      label: "IVA 10%",
      inputMode: "percentage",
      percentageValue: 10,
      distributionMethod: "proportional",
    };
    const propResult = distributeAdditionalConcept(proportionalTax, {
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3"],
      participantItemSubtotalsCents: baseSubtotals,
      percentageBaseCents: 900,
      equalDistributionScope: "positive_net_consumption_only",
    });
    assert.equal(propResult.resolvedAmountCents, 90);
    assert.equal(propResult.perParticipant["p-1"]?.allocatedCents, 60);
    assert.equal(propResult.perParticipant["p-2"]?.allocatedCents, 30);
    assert.equal(propResult.perParticipant["p-3"], undefined);

    const equalConcept: AdditionalConceptInput = {
      id: "ac-tip",
      roomId: "r-1",
      ticketId: "tkt-1",
      conceptType: "tip",
      label: "Bote",
      inputMode: "fixed_amount",
      amountCents: 300,
      distributionMethod: "equal",
    };

    const equalPositiveOnly = distributeAdditionalConcept(equalConcept, {
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3"],
      participantItemSubtotalsCents: baseSubtotals,
      percentageBaseCents: 900,
      equalDistributionScope: "positive_net_consumption_only",
    });
    assert.equal(equalPositiveOnly.perParticipant["p-1"]?.allocatedCents, 150);
    assert.equal(equalPositiveOnly.perParticipant["p-2"]?.allocatedCents, 150);
    assert.equal(equalPositiveOnly.perParticipant["p-3"], undefined);

    const equalAllEligible = distributeAdditionalConcept(equalConcept, {
      activeEligibleParticipantIds: ["p-1", "p-2", "p-3"],
      participantItemSubtotalsCents: baseSubtotals,
      percentageBaseCents: 900,
      equalDistributionScope: "all_eligible_active",
    });
    assert.equal(equalAllEligible.perParticipant["p-1"]?.allocatedCents, 100);
    assert.equal(equalAllEligible.perParticipant["p-2"]?.allocatedCents, 100);
    assert.equal(equalAllEligible.perParticipant["p-3"]?.allocatedCents, 100);

    const manualConcept: AdditionalConceptInput = {
      id: "ac-manual",
      roomId: "r-1",
      ticketId: "tkt-1",
      conceptType: "other",
      label: "Cubierto",
      inputMode: "fixed_amount",
      amountCents: 250,
      distributionMethod: "manual",
      manualAllocations: [
        { participantId: "p-1", amountCents: 200 },
        { participantId: "p-2", amountCents: 50 },
      ],
    };
    const manualResult = distributeAdditionalConcept(manualConcept, {
      activeEligibleParticipantIds: ["p-1", "p-2"],
      participantItemSubtotalsCents: baseSubtotals,
      percentageBaseCents: 900,
      equalDistributionScope: "positive_net_consumption_only",
    });
    assert.equal(manualResult.perParticipant["p-1"]?.allocatedCents, 200);
    assert.equal(manualResult.perParticipant["p-2"]?.allocatedCents, 50);

    assert.throws(
      () =>
        distributeAdditionalConcept(
          {
            ...manualConcept,
            amountCents: 300,
          },
          {
            activeEligibleParticipantIds: ["p-1", "p-2"],
            participantItemSubtotalsCents: baseSubtotals,
            percentageBaseCents: 900,
            equalDistributionScope: "positive_net_consumption_only",
          },
        ),
      FinancialDomainError,
    );
  });

  it("calcula la propina porcentual global después de aplicar el descuento global (decisión confirmada)", () => {
    const concepts: AdditionalConceptInput[] = [
      {
        id: "global-tip",
        roomId: "r-1",
        ticketId: null,
        conceptType: "tip",
        label: "Propina 10%",
        inputMode: "percentage",
        percentageValue: 10,
        distributionMethod: "proportional",
      },
      {
        id: "global-discount",
        roomId: "r-1",
        ticketId: null,
        conceptType: "discount",
        label: "Descuento global 10 €",
        inputMode: "fixed_amount",
        amountCents: 1000,
        distributionMethod: "proportional",
      },
    ];

    // 100 € (10_000 cents) - 10 € (1_000 cents) = 90 € (9_000 cents) -> 10% tip = 9 € (900 cents)
    const resolved = resolveAdditionalConceptGroup({
      concepts,
      activeEligibleParticipantIds: ["p-1", "p-2"],
      participantItemSubtotalsCents: { "p-1": 6000, "p-2": 4000 },
      itemsSubtotalCents: 10000,
      equalDistributionScope: "positive_net_consumption_only",
      percentageOrder: "discount_then_tip",
    });

    assert.equal(resolved.discountsTotalCents, 1000);
    assert.equal(resolved.tipsTotalCents, 900);
    assert.equal(resolved.perParticipantDiscountsCents["p-1"], 600);
    assert.equal(resolved.perParticipantDiscountsCents["p-2"], 400);
    assert.equal(resolved.perParticipantTipsCents["p-1"], 540);
    assert.equal(resolved.perParticipantTipsCents["p-2"], 360);
  });

  it("valida y agrega gastos manuales individuales (Regla 10)", () => {
    const validExpenses: ManualExpenseInput[] = [
      {
        id: "me-1",
        roomId: "r-1",
        ticketId: null,
        concept: "Taxi",
        amountCents: 1200,
        allocations: [
          { participantId: "p-1", amountCents: 700 },
          { participantId: "p-2", amountCents: 500 },
        ],
      },
    ];

    const sum = aggregateManualExpenses(validExpenses);
    assert.equal(sum.totalCents, 1200);
    assert.equal(sum.perParticipantCents["p-1"], 700);
    assert.equal(sum.perParticipantCents["p-2"], 500);

    assert.throws(
      () =>
        aggregateManualExpenses([
          {
            ...validExpenses[0]!,
            amountCents: 1500,
          },
        ]),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        aggregateManualExpenses([
          {
            ...validExpenses[0]!,
            amountCents: 0,
          },
        ]),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        aggregateManualExpenses([
          {
            ...validExpenses[0]!,
            allocations: [
              { participantId: "p-1", amountCents: 600 },
              { participantId: "p-1", amountCents: 600 },
            ],
          },
        ]),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        aggregateManualExpenses([
          {
            ...validExpenses[0]!,
            allocations: [
              { participantId: "p-1", amountCents: -100 },
              { participantId: "p-2", amountCents: 1300 },
            ],
          },
        ]),
      FinancialDomainError,
    );
  });

  it("cubre impuestos fijos/porcentuales, descuentos porcentuales, otros conceptos y validaciones de conceptos", () => {
    const concepts: AdditionalConceptInput[] = [
      {
        id: "t-tax-fixed",
        roomId: "r-1",
        ticketId: "t-1",
        conceptType: "tax",
        label: "Tasa fija",
        inputMode: "fixed_amount",
        amountCents: 200,
        distributionMethod: "proportional",
      },
      {
        id: "t-disc-pct",
        roomId: "r-1",
        ticketId: "t-1",
        conceptType: "discount",
        label: "Dto 10%",
        inputMode: "percentage",
        percentageValue: 10,
        distributionMethod: "proportional",
      },
      {
        id: "t-other-pct",
        roomId: "r-1",
        ticketId: "t-1",
        conceptType: "other",
        label: "Gestión 5%",
        inputMode: "percentage",
        percentageValue: 5,
        distributionMethod: "equal",
      },
    ];

    const group = resolveAdditionalConceptGroup({
      concepts,
      activeEligibleParticipantIds: ["p-1", "p-2"],
      participantItemSubtotalsCents: { "p-1": 600, "p-2": 400 },
      itemsSubtotalCents: 1000,
      equalDistributionScope: "positive_net_consumption_only",
      percentageOrder: "independent_items_subtotal",
    });

    assert.equal(group.taxesTotalCents, 200);
    assert.equal(group.discountsTotalCents, 100);
    assert.equal(group.othersTotalCents, 50);
    assert.equal(group.perParticipantTaxesCents["p-1"], 120);
    assert.equal(group.perParticipantTaxesCents["p-2"], 80);
    assert.equal(group.perParticipantOthersCents["p-1"], 25);
    assert.equal(group.perParticipantOthersCents["p-2"], 25);

    assert.throws(
      () =>
        distributeAdditionalConcept(
          {
            id: "bad-pct",
            roomId: "r-1",
            ticketId: null,
            conceptType: "tip",
            label: "Sin %",
            inputMode: "percentage",
            distributionMethod: "equal",
          },
          {
            activeEligibleParticipantIds: ["p-1"],
            participantItemSubtotalsCents: { "p-1": 100 },
            percentageBaseCents: 100,
            equalDistributionScope: "positive_net_consumption_only",
          },
        ),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        distributeAdditionalConcept(
          {
            id: "bad-amt",
            roomId: "r-1",
            ticketId: null,
            conceptType: "tax",
            label: "Sin importe",
            inputMode: "fixed_amount",
            distributionMethod: "equal",
          },
          {
            activeEligibleParticipantIds: ["p-1"],
            participantItemSubtotalsCents: { "p-1": 100 },
            percentageBaseCents: 100,
            equalDistributionScope: "positive_net_consumption_only",
          },
        ),
      FinancialDomainError,
    );

    assert.throws(
      () =>
        distributeAdditionalConcept(
          {
            id: "dup-man",
            roomId: "r-1",
            ticketId: null,
            conceptType: "other",
            label: "Dup",
            inputMode: "fixed_amount",
            amountCents: 100,
            distributionMethod: "manual",
            manualAllocations: [
              { participantId: "p-1", amountCents: 50 },
              { participantId: "p-1", amountCents: 50 },
            ],
          },
          {
            activeEligibleParticipantIds: ["p-1"],
            participantItemSubtotalsCents: { "p-1": 100 },
            percentageBaseCents: 100,
            equalDistributionScope: "positive_net_consumption_only",
          },
        ),
      FinancialDomainError,
    );
  });
});
