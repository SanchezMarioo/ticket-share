import type { Cents } from "@/features/products/types/product";
import type {
  ProductLineItem,
  ProductQuantityUpdateCheck,
  ProductValuationSummary,
} from "@/features/products/types/product";

const QUANTITY_SCALE_FACTOR = BigInt(10_000);
const ZERO_UNITS = BigInt(0);

/**
 * Converts a finite decimal quantity (up to 4 fractional digits) into an exact scaled BigInt
 * (unit = 10^-4) to eliminate IEEE-754 floating-point drift during allocation checks.
 */
export function toQuantityTenThousandths(quantity: number): bigint {
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 1_000_000_000) {
    throw new RangeError(`Cantidad inválida: ${quantity}`);
  }
  const normalized = quantity.toFixed(4);
  const [wholePart = "0", fracPart = "0000"] = normalized.split(".");
  return BigInt(wholePart) * QUANTITY_SCALE_FACTOR + BigInt(fracPart.padEnd(4, "0").slice(0, 4));
}

/**
 * Converts scaled ten-thousandths BigInt back to a decimal quantity (exact up to 4 decimals).
 */
export function fromQuantityTenThousandths(units: bigint): number {
  if (units < ZERO_UNITS) {
    throw new RangeError("Las unidades escaladas no pueden ser negativas.");
  }
  return Number(units) / Number(QUANTITY_SCALE_FACTOR);
}

/**
 * Evaluates net valuation for a product line item (supports unit pricing, weight pricing, and 3x2 promos).
 */
export function summarizeProductValuation(product: ProductLineItem): ProductValuationSummary {
  const grossTotalCents =
    product.grossTotalCents !== undefined && product.grossTotalCents !== null
      ? product.grossTotalCents
      : product.totalPriceCents + product.lineDiscountCents;

  return {
    productId: product.id,
    grossTotalCents,
    lineDiscountCents: product.lineDiscountCents,
    netTotalCents: product.totalPriceCents,
    hasPromotion: product.lineDiscountCents > 0 || Boolean(product.promoLabel),
  };
}

/**
 * Sums net line totals across a list of products using integer BigInt accumulation before range checking.
 */
export function sumProductsNetTotalCents(products: readonly ProductLineItem[]): Cents {
  let total = ZERO_UNITS;
  for (const product of products) {
    if (!Number.isSafeInteger(product.totalPriceCents) || product.totalPriceCents < 0) {
      throw new RangeError(`Importe neto inválido en producto "${product.id}".`);
    }
    total += BigInt(product.totalPriceCents);
  }
  const numeric = Number(total);
  if (!Number.isSafeInteger(numeric)) {
    throw new RangeError("La suma de productos excede el rango entero seguro.");
  }
  return numeric;
}

/**
 * Checks whether a product's total quantity can be safely updated without violating Rule 6
 * against already assigned consumptions.
 */
export function validateProductQuantityUpdate(
  nextQuantity: number,
  alreadyAssignedTenThousandths: bigint,
): ProductQuantityUpdateCheck {
  const requestedUnits = toQuantityTenThousandths(nextQuantity);
  if (requestedUnits <= ZERO_UNITS) {
    return {
      allowed: false,
      requestedUnitsTenThousandths: requestedUnits,
      assignedUnitsTenThousandths: alreadyAssignedTenThousandths,
      excessUnitsTenThousandths: alreadyAssignedTenThousandths,
      reason: "La cantidad del producto debe ser mayor que cero.",
    };
  }

  if (requestedUnits < alreadyAssignedTenThousandths) {
    return {
      allowed: false,
      requestedUnitsTenThousandths: requestedUnits,
      assignedUnitsTenThousandths: alreadyAssignedTenThousandths,
      excessUnitsTenThousandths: alreadyAssignedTenThousandths - requestedUnits,
      reason:
        "No se puede reducir la cantidad total por debajo de los consumos ya asignados por los participantes.",
    };
  }

  return {
    allowed: true,
    requestedUnitsTenThousandths: requestedUnits,
    assignedUnitsTenThousandths: alreadyAssignedTenThousandths,
    excessUnitsTenThousandths: ZERO_UNITS,
  };
}
