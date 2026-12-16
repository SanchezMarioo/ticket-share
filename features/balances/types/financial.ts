import type { ItemConsumptionEntry } from "@/features/consumptions/types/consumption";
import type { RoomParticipantEntity } from "@/features/participants/types/participant-policy";
import type { Cents, ProductLineItem, Quantity } from "@/features/products/types/product";
import type {
  TicketDomainEntity,
  TicketParticipantEligibility,
} from "@/features/tickets/types/ticket-domain";

export type ConceptType = "tax" | "discount" | "tip" | "other";

export type ConceptInputMode = "fixed_amount" | "percentage";

export type ConceptDistributionMethod = "proportional" | "equal" | "manual";

/**
 * Pending decision policy: controls whether participants with 0 net product consumption
 * participate when an additional concept uses `distributionMethod = "equal"`.
 */
export type EqualDistributionScope = "positive_net_consumption_only" | "all_eligible_active";

/**
 * Configures calculation base ordering when room-global discounts and room-global percentage tips
 * or non-discount concepts coexist.
 */
export type GlobalConceptPercentageOrder = "discount_then_tip" | "independent_items_subtotal";

export interface FinancialPolicyConfig {
  equalDistributionScope: EqualDistributionScope;
  globalConceptPercentageOrder: GlobalConceptPercentageOrder;
}

export const DEFAULT_FINANCIAL_POLICY: FinancialPolicyConfig = {
  equalDistributionScope: "all_eligible_active",
  globalConceptPercentageOrder: "discount_then_tip",
};

export interface ManualConceptAllocationInput {
  participantId: string;
  amountCents: Cents;
}

export interface AdditionalConceptInput {
  id: string;
  roomId: string;
  /** `null` applies at global room level across all tickets; non-null scopes to one ticket. */
  ticketId: string | null;
  conceptType: ConceptType;
  label: string;
  inputMode: ConceptInputMode;
  /** Required when `inputMode === "percentage"`. Value between 0 and 100 (up to 4 decimals). */
  percentageValue?: number | null;
  /** Required when `inputMode === "fixed_amount"`. Integer cents (>= 0). */
  amountCents?: Cents | null;
  distributionMethod: ConceptDistributionMethod;
  /** Required when `distributionMethod === "manual"`. */
  manualAllocations?: readonly ManualConceptAllocationInput[];
}

export interface ManualExpenseAllocationInput {
  participantId: string;
  amountCents: Cents;
}

export interface ManualExpenseInput {
  id: string;
  roomId: string;
  /** Optional ticket link (`null` = general room expense). */
  ticketId: string | null;
  concept: string;
  amountCents: Cents;
  allocations: readonly ManualExpenseAllocationInput[];
}

export interface TicketCalculationInput {
  ticket: TicketDomainEntity;
  eligibleParticipants: readonly TicketParticipantEligibility[];
  products: readonly ProductLineItem[];
  consumptions: readonly ItemConsumptionEntry[];
}

export interface RoomBalanceCalculationInput {
  roomId: string;
  /** ISO 4217 3-letter uppercase code (e.g. EUR). */
  currency: string;
  participants: readonly RoomParticipantEntity[];
  tickets: readonly TicketCalculationInput[];
  manualExpenses: readonly ManualExpenseInput[];
  additionalConcepts: readonly AdditionalConceptInput[];
  policy: FinancialPolicyConfig;
}

export interface CentShareAllocation {
  id: string;
  baseCents: Cents;
  centAdjustmentCents: Cents;
  allocatedCents: Cents;
}

export interface CentAllocationResult {
  totalRequestedCents: Cents;
  totalAllocatedCents: Cents;
  unallocatedCents: Cents;
  sharesById: Readonly<Record<string, CentShareAllocation>>;
}

export interface ParticipantProductCharge {
  productId: string;
  productName: string;
  promoLabel: string | null;
  explicitQuantity: Quantity;
  explicitCents: Cents;
  explicitCentAdjustmentCents: Cents;
  leftoverQuantity: Quantity;
  leftoverCents: Cents;
  leftoverCentAdjustmentCents: Cents;
  totalCents: Cents;
}

export interface ProductItemAllocationBreakdown {
  productId: string;
  ticketId: string;
  totalPriceCents: Cents;
  explicitPoolCents: Cents;
  leftoverPoolCents: Cents;
  unassignedCents: Cents;
  explicitAssignedQuantity: Quantity;
  leftoverQuantity: Quantity;
  participantCharges: Readonly<Record<string, ParticipantProductCharge>>;
}

export interface AllocatedConceptBreakdown {
  conceptId: string;
  ticketId: string | null;
  conceptType: ConceptType;
  label: string;
  distributionMethod: ConceptDistributionMethod;
  resolvedAmountCents: Cents;
  unallocatedCents: Cents;
  perParticipant: Readonly<Record<string, CentShareAllocation>>;
}

export interface ParticipantTicketBreakdown {
  ticketId: string;
  ticketTitle: string;
  explicitItemsCents: Cents;
  leftoverItemsCents: Cents;
  itemsTotalCents: Cents;
  manualExpensesCents: Cents;
  taxesCents: Cents;
  tipsCents: Cents;
  othersCents: Cents;
  discountsCents: Cents;
  centAdjustmentCents: Cents;
  totalCents: Cents;
  products: readonly ParticipantProductCharge[];
}

export interface TicketBalanceResult {
  ticketId: string;
  ticketTitle: string;
  itemsSubtotalCents: Cents;
  explicitItemsSubtotalCents: Cents;
  leftoverItemsSubtotalCents: Cents;
  unassignedItemsCents: Cents;
  manualExpensesTotalCents: Cents;
  taxesTotalCents: Cents;
  tipsTotalCents: Cents;
  othersTotalCents: Cents;
  discountsTotalCents: Cents;
  unallocatedConceptsCents: Cents;
  computedGrandTotalCents: Cents;
  declaredTotalCents: Cents | null;
  /** Computed total minus declared receipt total when `declaredTotalCents` is available. */
  declaredDiscrepancyCents: Cents | null;
  productBreakdowns: readonly ProductItemAllocationBreakdown[];
  conceptBreakdowns: readonly AllocatedConceptBreakdown[];
  perParticipantTotalsCents: Readonly<Record<string, Cents>>;
}

export interface ParticipantBalanceSummary {
  participantId: string;
  displayName: string;
  status: RoomParticipantEntity["status"];
  kind: RoomParticipantEntity["kind"];
  explicitItemsCents: Cents;
  leftoverItemsCents: Cents;
  itemsTotalCents: Cents;
  manualExpensesCents: Cents;
  taxesCents: Cents;
  tipsCents: Cents;
  othersCents: Cents;
  discountsCents: Cents;
  /** Signed net informational rounding delta summed across item lines and non-manual concepts. */
  centAdjustmentCents: Cents;
  /** Amount clamped if discounts exceeded gross positive charges for this participant. */
  discountExcessClampedCents: Cents;
  totalDueCents: Cents;
  ticketBreakdowns: readonly ParticipantTicketBreakdown[];
  globalManualExpensesCents: Cents;
  globalTaxesCents: Cents;
  globalTipsCents: Cents;
  globalOthersCents: Cents;
  globalDiscountsCents: Cents;
}

export interface RoomBalanceDiagnostic {
  code:
    | "UNASSIGNED_ITEM_CENTS"
    | "UNALLOCATED_CONCEPT_CENTS"
    | "DISCOUNT_EXCEEDED_PARTICIPANT_GROSS"
    | "TICKET_DECLARED_TOTAL_MISMATCH";
  message: string;
  ticketId?: string;
  conceptId?: string;
  participantId?: string;
  amountCents?: Cents;
}

export interface RoomBalanceResult {
  roomId: string;
  currency: string;
  policyApplied: FinancialPolicyConfig;
  itemsTotalCents: Cents;
  explicitItemsTotalCents: Cents;
  leftoverItemsTotalCents: Cents;
  unassignedItemsTotalCents: Cents;
  manualExpensesTotalCents: Cents;
  taxesTotalCents: Cents;
  tipsTotalCents: Cents;
  othersTotalCents: Cents;
  discountsTotalCents: Cents;
  unallocatedConceptsTotalCents: Cents;
  roomGrandTotalCents: Cents;
  sumParticipantDueCents: Cents;
  /** Exact reconciliation delta: should be 0 when all items/concepts are assignable and unclamped. */
  reconciliationDeltaCents: Cents;
  tickets: readonly TicketBalanceResult[];
  globalConceptBreakdowns: readonly AllocatedConceptBreakdown[];
  participants: readonly ParticipantBalanceSummary[];
  diagnostics: readonly RoomBalanceDiagnostic[];
}
