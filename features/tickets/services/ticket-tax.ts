import { computePercentageAmountCents } from "@/features/balances/services/amount-calculator";
import { calculateTicketBalance } from "@/features/balances/services/ticket-balance";
import {
  DEFAULT_FINANCIAL_POLICY,
  type AdditionalConceptInput,
} from "@/features/balances/types/financial";
import type { RoomParticipantEntity } from "@/features/participants/types/participant-policy";
import type { Cents, ProductLineItem } from "@/features/products/types/product";
import type {
  TicketAdditionalConceptSummary,
  TicketDetailSummary,
} from "@/features/tickets/types/ticket-domain";

export const VAT_PRESET_RATES = [0, 4, 10, 21] as const;

export type VatPresetRate = (typeof VAT_PRESET_RATES)[number];

export type VatRateSelection = "0" | "4" | "10" | "21" | "custom";

export interface TicketConceptDraftPayload {
  conceptType: "tax" | "discount" | "tip" | "other";
  label: string;
  inputMode: "fixed_amount" | "percentage";
  percentageValue?: number | null;
  amountCents: number;
  distributionMethod: "proportional" | "equal" | "manual";
  manualAllocations?: Array<{ participantId: string; amountCents: Cents }>;
}

export interface TicketTaxSummary {
  pricesIncludeVat: boolean;
  /** Active VAT percentage (0..100) when `pricesIncludeVat === false` and percentage VAT is set; `null` if VAT is already included or tax is fixed-amount. */
  vatPercentage: number | null;
  /** `true` when ticket has a fixed-amount `tax` concept without percentage (e.g., OCR total tax with unreadable rate). */
  hasFixedTaxFallback: boolean;
  itemsSubtotalCents: Cents;
  vatAmountCents: Cents;
  otherConceptsNetCents: Cents;
  totalWithVatCents: Cents;
  effectiveTotalCents: Cents;
  /** `declaredTotalCents - effectiveTotalCents` when `declaredTotalCents !== null`. */
  declaredDiscrepancyCents: Cents | null;
  /** Rounding policy identifier for UI/audit clarity. */
  roundingPolicy: "half_up_per_ticket_subtotal";
}

export interface TicketParticipantTaxShare {
  participantId: string;
  itemsTotalCents: Cents;
  vatShareCents: Cents;
  otherConceptsNetCents: Cents;
  totalDueCents: Cents;
}

/**
 * Normalizes a VAT percentage to at most 4 decimal places (`NUMERIC(7,4)`), clamped to `[0, 100]`.
 */
export function normalizeVatPercentage(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError("VAT percentage must be a finite number");
  }
  const scaled = Math.round(value * 10_000);
  if (scaled < 0 || scaled > 1_000_000) {
    throw new RangeError("VAT percentage must be between 0 and 100");
  }
  return scaled / 10_000;
}

/**
 * Formats a VAT percentage concisely for labels/UI (e.g. `10`, `21`, `10.5`).
 */
export function formatVatPercentage(value: number): string {
  const normalized = normalizeVatPercentage(value);
  return Number.isInteger(normalized)
    ? String(normalized)
    : normalized.toString().replace(/\.?0+$/, "");
}

/**
 * Maps a numeric VAT rate to the UI selector option (`0`, `4`, `10`, `21`, or `custom`).
 */
export function resolveVatRateSelection(vatPercentage: number | null): VatRateSelection {
  if (vatPercentage === null) {
    return "10";
  }
  const normalized = normalizeVatPercentage(vatPercentage);
  if (normalized === 0) return "0";
  if (normalized === 4) return "4";
  if (normalized === 10) return "10";
  if (normalized === 21) return "21";
  return "custom";
}

/**
 * Builds the persisted `additional_concepts` draft representing proportional ticket VAT.
 * Uses integer-cent BigInt half-up rounding via `computePercentageAmountCents`:
 * `vatCents = ((subtotalCents * round(pct * 10000)) + 500_000) / 1_000_000`.
 */
export function buildVatTaxConceptDraft(
  vatPercentage: number,
  itemsSubtotalCents: Cents,
): TicketConceptDraftPayload {
  const normalized = normalizeVatPercentage(vatPercentage);
  return {
    conceptType: "tax",
    label: `IVA (${formatVatPercentage(normalized)}%)`,
    inputMode: "percentage",
    percentageValue: normalized,
    amountCents: computePercentageAmountCents(itemsSubtotalCents, normalized),
    distributionMethod: "proportional",
  };
}

/**
 * Computes the complete VAT & total summary for any ticket state.
 * - When `pricesIncludeVat === true`, `vatAmountCents = 0` and item subtotals already reflect final prices.
 * - When `pricesIncludeVat === false`, computes `IVA = subtotal * porcentaje / 100` using deterministic
 *   half-up integer-cent rounding (or fixed-amount tax fallback if OCR lacked percentage).
 */
export function computeTicketTaxSummary(params: {
  pricesIncludeVat: boolean;
  vatPercentage: number | null;
  itemsSubtotalCents: Cents;
  declaredTotalCents?: Cents | null;
  otherConcepts?: ReadonlyArray<
    Pick<
      TicketAdditionalConceptSummary,
      "conceptType" | "amountCents" | "inputMode" | "percentageValue"
    >
  >;
  fixedTaxFallbackCents?: Cents;
}): TicketTaxSummary {
  const itemsSubtotalCents = Math.max(0, Math.trunc(params.itemsSubtotalCents));

  let vatAmountCents = 0;
  let normalizedPct: number | null = null;
  let hasFixedTaxFallback = false;

  if (!params.pricesIncludeVat) {
    if (params.vatPercentage !== null) {
      normalizedPct = normalizeVatPercentage(params.vatPercentage);
      vatAmountCents = computePercentageAmountCents(itemsSubtotalCents, normalizedPct);
    } else if (params.fixedTaxFallbackCents !== undefined && params.fixedTaxFallbackCents >= 0) {
      hasFixedTaxFallback = true;
      vatAmountCents = params.fixedTaxFallbackCents;
    } else {
      normalizedPct = 0;
      vatAmountCents = 0;
    }
  }

  const otherConceptsNetCents = (params.otherConcepts ?? [])
    .filter((concept) => concept.conceptType !== "tax")
    .reduce((acc, concept) => {
      const resolvedCents =
        concept.inputMode === "percentage" && concept.percentageValue !== null
          ? computePercentageAmountCents(itemsSubtotalCents, concept.percentageValue)
          : concept.amountCents;
      return concept.conceptType === "discount" ? acc - resolvedCents : acc + resolvedCents;
    }, 0);

  const totalWithVatCents = itemsSubtotalCents + vatAmountCents;
  const effectiveTotalCents = totalWithVatCents + otherConceptsNetCents;
  const declaredDiscrepancyCents =
    params.declaredTotalCents !== undefined && params.declaredTotalCents !== null
      ? params.declaredTotalCents - effectiveTotalCents
      : null;

  return {
    pricesIncludeVat: params.pricesIncludeVat,
    vatPercentage: normalizedPct,
    hasFixedTaxFallback,
    itemsSubtotalCents,
    vatAmountCents,
    otherConceptsNetCents,
    totalWithVatCents,
    effectiveTotalCents,
    declaredDiscrepancyCents,
    roundingPolicy: "half_up_per_ticket_subtotal",
  };
}

/**
 * Extracts persisted VAT state & summary from a loaded `TicketDetailSummary`.
 */
export function extractTicketTaxSummary(
  ticket: Pick<
    TicketDetailSummary,
    "pricesIncludeVat" | "concepts" | "itemsSubtotalCents" | "declaredTotalCents"
  >,
): TicketTaxSummary {
  const taxConcepts = ticket.concepts.filter((concept) => concept.conceptType === "tax");
  const percentageTax = taxConcepts.find(
    (concept) => concept.inputMode === "percentage" && concept.percentageValue !== null,
  );
  const fixedTaxSum = taxConcepts.reduce(
    (acc, concept) => (concept.inputMode === "fixed_amount" ? acc + concept.amountCents : acc),
    0,
  );
  const otherConcepts = ticket.concepts.filter((concept) => concept.conceptType !== "tax");

  if (ticket.pricesIncludeVat) {
    return computeTicketTaxSummary({
      pricesIncludeVat: true,
      vatPercentage: null,
      itemsSubtotalCents: ticket.itemsSubtotalCents,
      declaredTotalCents: ticket.declaredTotalCents,
      otherConcepts,
    });
  }

  return computeTicketTaxSummary({
    pricesIncludeVat: false,
    vatPercentage: percentageTax?.percentageValue ?? (taxConcepts.length === 0 ? 0 : null),
    fixedTaxFallbackCents: !percentageTax && taxConcepts.length > 0 ? fixedTaxSum : undefined,
    itemsSubtotalCents: ticket.itemsSubtotalCents,
    declaredTotalCents: ticket.declaredTotalCents,
    otherConcepts,
  });
}

/**
 * Rebuilds a ticket's `concepts` list after changing VAT settings while preserving unrelated concepts
 * (such as discounts, tips, or custom charges).
 */
export function mergeVatConceptIntoConcepts(params: {
  existingConcepts: readonly TicketAdditionalConceptSummary[];
  pricesIncludeVat: boolean;
  vatPercentage: number;
  itemsSubtotalCents: Cents;
}): TicketConceptDraftPayload[] {
  const nonTaxConcepts: TicketConceptDraftPayload[] = params.existingConcepts
    .filter((concept) => concept.conceptType !== "tax")
    .map((concept) => ({
      conceptType: concept.conceptType,
      label: concept.label,
      inputMode: concept.inputMode,
      percentageValue: concept.percentageValue,
      amountCents:
        concept.inputMode === "percentage" && concept.percentageValue !== null
          ? computePercentageAmountCents(params.itemsSubtotalCents, concept.percentageValue)
          : concept.amountCents,
      distributionMethod: concept.distributionMethod,
      manualAllocations:
        concept.distributionMethod === "manual" ? (concept.manualAllocations ?? []) : undefined,
    }));

  if (params.pricesIncludeVat) {
    return nonTaxConcepts;
  }

  return [
    buildVatTaxConceptDraft(params.vatPercentage, params.itemsSubtotalCents),
    ...nonTaxConcepts,
  ];
}

/**
 * Computes exact per-participant base item subtotals, proportional ticket VAT share (with Hamilton
 * largest-remainder cent adjustment), and total owed for a single ticket by delegating directly to
 * `calculateTicketBalance`. Never duplicates financial or rounding logic.
 */
export function calculateTicketParticipantTaxBreakdown(params: {
  roomId: string;
  ticket: TicketDetailSummary;
  activeParticipantIds: readonly string[];
}): {
  summary: TicketTaxSummary;
  unassignedItemsCents: Cents;
  shares: Record<string, TicketParticipantTaxShare>;
} {
  const { roomId, ticket, activeParticipantIds } = params;
  const summary = extractTicketTaxSummary(ticket);

  if (ticket.items.length === 0) {
    return {
      summary,
      unassignedItemsCents: 0,
      shares: {},
    };
  }

  const eligibleSet = new Set(ticket.eligibleParticipantIds);
  const allParticipantIds = new Set<string>([
    ...activeParticipantIds,
    ...ticket.eligibleParticipantIds,
    ...ticket.items.flatMap((item) => item.consumptions.map((cons) => cons.participantId)),
  ]);

  const roomParticipantsById = new Map<string, RoomParticipantEntity>();
  for (const participantId of allParticipantIds) {
    const isActive = activeParticipantIds.includes(participantId);
    roomParticipantsById.set(participantId, {
      id: participantId,
      roomId,
      kind: "registered",
      role: "participant",
      status: isActive ? "active" : "left",
      displayName: participantId,
      shortName: participantId.slice(0, 6),
      colorToken: "teal",
      ticketParticipationScope: "all_existing_and_future",
      confirmationStatus: "pending",
    });
  }

  const products: ProductLineItem[] = ticket.items.map((item) => ({
    id: item.id,
    ticketId: ticket.id,
    name: item.name,
    note: item.note,
    unitPriceCents: item.unitPriceCents,
    quantity: item.quantity,
    unitOfMeasure: item.unitOfMeasure,
    grossTotalCents: item.grossTotalCents,
    lineDiscountCents: item.lineDiscountCents,
    totalPriceCents: item.totalPriceCents,
    promoLabel: item.promoLabel,
    displayOrder: item.displayOrder,
  }));

  const consumptions = ticket.items.flatMap((item) =>
    item.consumptions.map((cons) => ({
      id: cons.id,
      ticketId: ticket.id,
      ticketItemId: cons.ticketItemId,
      participantId: cons.participantId,
      quantity: cons.quantity,
      source: cons.assignmentSource,
      status: cons.allocationStatus,
    })),
  );

  const ticketConcepts: AdditionalConceptInput[] = ticket.concepts.map((concept) => ({
    id: concept.id,
    roomId,
    ticketId: ticket.id,
    conceptType: concept.conceptType,
    label: concept.label,
    inputMode: concept.inputMode,
    percentageValue: concept.percentageValue,
    amountCents: concept.amountCents,
    distributionMethod: concept.distributionMethod,
    manualAllocations:
      concept.distributionMethod === "manual" ? (concept.manualAllocations ?? []) : undefined,
  }));

  const balance = calculateTicketBalance({
    ticketInput: {
      ticket: {
        id: ticket.id,
        roomId,
        title: ticket.title,
        merchantName: ticket.merchantName,
        status: ticket.status,
        ocrStatus: ticket.ocrStatus,
        declaredTotalCents: ticket.declaredTotalCents,
      },
      eligibleParticipants: Array.from(eligibleSet).map((participantId) => ({
        ticketId: ticket.id,
        participantId,
        isEligible: true,
        inclusionReason: "initial_scope",
      })),
      products,
      consumptions,
    },
    roomParticipantsById,
    ticketManualExpenses: [],
    ticketConcepts,
    policy: DEFAULT_FINANCIAL_POLICY,
  });

  const shares: Record<string, TicketParticipantTaxShare> = {};
  for (const [participantId, row] of Object.entries(balance.participantBreakdowns)) {
    const otherConceptsNetCents =
      row.tipsCents + row.othersCents + row.manualExpensesCents - row.discountsCents;

    if (
      row.itemsTotalCents > 0 ||
      row.taxesCents > 0 ||
      otherConceptsNetCents !== 0 ||
      row.totalCents > 0
    ) {
      shares[participantId] = {
        participantId,
        itemsTotalCents: row.itemsTotalCents,
        vatShareCents: row.taxesCents,
        otherConceptsNetCents,
        totalDueCents: row.totalCents,
      };
    }
  }

  return {
    summary,
    unassignedItemsCents: balance.summary.unassignedItemsCents,
    shares,
  };
}
