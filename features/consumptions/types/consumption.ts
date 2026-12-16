import type { Quantity } from "@/features/products/types/product";

export type ConsumptionSource = "self_assigned" | "host_assigned";

export type ConsumptionStatus = "active" | "frozen";

export type LeftHandlingStrategy =
  "keep_consumptions" | "release_consumptions" | "redistribute_remaining";

/**
 * Pending decision policy: controls what happens to pre-existing manual expense allocations
 * when a participant leaves and the host selects `release_consumptions` / `redistribute_remaining`.
 */
export type ManualExpensesOnExitPolicy =
  "preserve_manual_allocations" | "require_manual_reassignment";

export interface ParticipantExitPolicy {
  manualExpensesOnRelease: ManualExpensesOnExitPolicy;
}

export interface ItemConsumptionEntry {
  id: string;
  ticketItemId: string;
  ticketId: string;
  participantId: string;
  quantity: Quantity;
  source: ConsumptionSource;
  status: ConsumptionStatus;
}

export interface ItemConsumptionValidationError {
  code:
    | "OVER_ALLOCATED"
    | "INELIGIBLE_PARTICIPANT"
    | "MISMATCHED_PRODUCT_OR_TICKET"
    | "INVALID_QUANTITY";
  message: string;
  participantId?: string;
}

export interface ItemConsumptionState {
  ticketItemId: string;
  totalProductQuantity: Quantity;
  totalProductUnitsTenThousandths: bigint;
  explicitAssignedQuantity: Quantity;
  explicitAssignedUnitsTenThousandths: bigint;
  /** Remaining unassigned quantity to be automatically distributed across active eligible participants. */
  leftoverQuantity: Quantity;
  leftoverUnitsTenThousandths: bigint;
  /** Explicit validated entries preserved verbatim (never includes synthetic leftover rows). */
  explicitEntries: readonly ItemConsumptionEntry[];
  /** Active participants eligible for automatic leftover distribution on this ticket. */
  leftoverRecipientIds: readonly string[];
  errors: readonly ItemConsumptionValidationError[];
}

export interface ParticipantExitPlan {
  participantId: string;
  strategy: LeftHandlingStrategy;
  updatedConsumptions: readonly ItemConsumptionEntry[];
  releasedConsumptionIds: readonly string[];
  frozenConsumptionIds: readonly string[];
  /** True if manual_expense_allocations for this participant must be reviewed/reassigned by the host. */
  requiresManualExpenseReassignment: boolean;
  preservesManualExpenseAllocations: boolean;
}
