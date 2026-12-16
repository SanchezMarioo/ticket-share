/**
 * Integer monetary amount expressed in the smallest indivisible unit of the room's currency
 * (e.g. cents for EUR/USD). Must always be a finite safe integer; never use floats for money.
 */
export type Cents = number;

/**
 * Quantity supporting integer and fractional values up to 4 decimal places (e.g. 0.5, 0.3333, 1.25 kg).
 * Converted internally to scaled BigInt ten-thousandths during calculations to prevent float drift.
 */
export type Quantity = number;

export interface ProductLineItem {
  id: string;
  ticketId: string;
  name: string;
  category?: string | null;
  note?: string | null;
  unitPriceCents: Cents;
  quantity: Quantity;
  unitOfMeasure: string;
  /** Optional gross total before line-level discounts (e.g. 3x2 promotion). */
  grossTotalCents?: Cents | null;
  /** Discount applied directly to this product line. */
  lineDiscountCents: Cents;
  /** Authoritative net total in cents for this line item (divided across consumed quantities). */
  totalPriceCents: Cents;
  promoLabel?: string | null;
  displayOrder: number;
}

export interface ProductQuantityUpdateCheck {
  allowed: boolean;
  requestedUnitsTenThousandths: bigint;
  assignedUnitsTenThousandths: bigint;
  excessUnitsTenThousandths: bigint;
  reason?: string;
}

export interface ProductValuationSummary {
  productId: string;
  grossTotalCents: Cents;
  lineDiscountCents: Cents;
  netTotalCents: Cents;
  hasPromotion: boolean;
}
