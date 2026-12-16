import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { productLineItemSchema } from "@/features/products/schemas/product.schema";
import {
  fromQuantityTenThousandths,
  summarizeProductValuation,
  sumProductsNetTotalCents,
  toQuantityTenThousandths,
  validateProductQuantityUpdate,
} from "@/features/products/services/product-valuation";
import type { ProductLineItem } from "@/features/products/types/product";

function makeProduct(overrides: Partial<ProductLineItem> = {}): ProductLineItem {
  return {
    id: "prod-1",
    ticketId: "tkt-1",
    name: "Cerveza artesana",
    unitPriceCents: 200,
    quantity: 3,
    unitOfMeasure: "unit",
    lineDiscountCents: 0,
    totalPriceCents: 600,
    displayOrder: 0,
    ...overrides,
  };
}

describe("Productos, cantidades exactas y valoración", () => {
  it("convierte cantidades fraccionarias exactas (0.25, 0.5, 1.25, 1.5) sin deriva IEEE-754", () => {
    assert.equal(toQuantityTenThousandths(0.25), BigInt(2500));
    assert.equal(toQuantityTenThousandths(0.5), BigInt(5000));
    assert.equal(toQuantityTenThousandths(1.25), BigInt(12500));
    assert.equal(toQuantityTenThousandths(1.5), BigInt(15000));
    assert.equal(toQuantityTenThousandths(0.1) + toQuantityTenThousandths(0.2), BigInt(3000));

    assert.equal(fromQuantityTenThousandths(BigInt(2500)), 0.25);
    assert.equal(fromQuantityTenThousandths(BigInt(5000)), 0.5);
    assert.equal(fromQuantityTenThousandths(BigInt(12500)), 1.25);
    assert.equal(fromQuantityTenThousandths(BigInt(15000)), 1.5);
  });

  it("rechaza cantidades inválidas, negativas o fuera de rango", () => {
    assert.throws(() => toQuantityTenThousandths(-0.25), RangeError);
    assert.throws(() => toQuantityTenThousandths(Number.NaN), RangeError);
    assert.throws(() => toQuantityTenThousandths(2_000_000_000), RangeError);
    assert.throws(() => fromQuantityTenThousandths(BigInt(-1)), RangeError);
  });

  it("modela promociones 3x2 y descuentos de línea manteniendo totalPriceCents como verdad neta", () => {
    const promoProduct = makeProduct({
      grossTotalCents: 600,
      lineDiscountCents: 200,
      totalPriceCents: 400,
      promoLabel: "3x2",
    });

    const valuation = summarizeProductValuation(promoProduct);
    assert.deepEqual(valuation, {
      productId: "prod-1",
      grossTotalCents: 600,
      lineDiscountCents: 200,
      netTotalCents: 400,
      hasPromotion: true,
    });

    const standardValuation = summarizeProductValuation(makeProduct());
    assert.equal(standardValuation.hasPromotion, false);
    assert.equal(standardValuation.grossTotalCents, 600);
  });

  it("valida coherencia de grossTotalCents, lineDiscountCents, céntimos enteros y decimales en Zod", () => {
    const valid = productLineItemSchema.safeParse(
      makeProduct({
        quantity: 1.25,
        grossTotalCents: 600,
        lineDiscountCents: 150,
        totalPriceCents: 450,
        promoLabel: "2ª ud -50%",
      }),
    );
    assert.equal(valid.success, true);

    const floatCents = productLineItemSchema.safeParse(makeProduct({ totalPriceCents: 199.5 }));
    assert.equal(floatCents.success, false);

    const fiveDecimals = productLineItemSchema.safeParse(makeProduct({ quantity: 0.12345 }));
    assert.equal(fiveDecimals.success, false);

    const inconsistentGross = productLineItemSchema.safeParse(
      makeProduct({
        grossTotalCents: 600,
        lineDiscountCents: 100,
        totalPriceCents: 450,
      }),
    );
    assert.equal(inconsistentGross.success, false);
  });

  it("suma importes netos de productos y bloquea reducción por debajo de consumos asignados", () => {
    assert.equal(
      sumProductsNetTotalCents([
        makeProduct({ id: "p1", totalPriceCents: 400 }),
        makeProduct({ id: "p2", totalPriceCents: 355 }),
      ]),
      755,
    );

    assert.throws(
      () => sumProductsNetTotalCents([makeProduct({ totalPriceCents: -10 })]),
      RangeError,
    );
    assert.throws(
      () => sumProductsNetTotalCents([makeProduct({ totalPriceCents: 12.5 })]),
      RangeError,
    );

    const allowedCheck = validateProductQuantityUpdate(2.5, toQuantityTenThousandths(2.5));
    assert.equal(allowedCheck.allowed, true);
    assert.equal(allowedCheck.excessUnitsTenThousandths, BigInt(0));

    const blockedCheck = validateProductQuantityUpdate(1.25, toQuantityTenThousandths(1.5));
    assert.equal(blockedCheck.allowed, false);
    assert.equal(blockedCheck.excessUnitsTenThousandths, BigInt(2500));

    const zeroCheck = validateProductQuantityUpdate(0, BigInt(0));
    assert.equal(zeroCheck.allowed, false);
  });
});
