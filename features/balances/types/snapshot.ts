import type { ParticipantColorToken } from "@/features/profile/schemas/profile.schema";
import type { Cents } from "@/features/products/types/product";
import type {
  ParticipantKind,
  ParticipantRole,
  ParticipantStatus,
} from "@/features/participants/types/participant";

export interface SnapshotTicketSummary {
  ticketId: string;
  title: string;
  merchantName: string | null;
  status: string;
  pricesIncludeVat: boolean;
  declaredTotalCents: Cents | null;
  itemsSubtotalCents: Cents;
}

export interface SnapshotConceptAllocationEntry {
  participantId: string;
  amountCents: Cents;
}

export interface SnapshotConceptSummary {
  conceptId: string;
  ticketId: string | null;
  label: string;
  conceptType: "tax" | "discount" | "tip" | "other";
  inputMode: "fixed_amount" | "percentage";
  percentageValue: number | null;
  amountCents: Cents;
  distributionMethod: "proportional" | "equal" | "manual";
  isVat: boolean;
  allocations: readonly SnapshotConceptAllocationEntry[];
}

export interface SnapshotManualExpenseSummary {
  expenseId: string;
  ticketId: string | null;
  concept: string;
  amountCents: Cents;
  allocations: readonly SnapshotConceptAllocationEntry[];
}

export interface SnapshotParticipantItemLine {
  itemId: string;
  ticketId: string;
  ticketTitle: string;
  itemName: string;
  itemQuantity: number;
  itemTotalPriceCents: Cents;
  explicitQuantity: number;
  explicitCents: Cents;
  leftoverCents: Cents;
  totalCents: Cents;
}

export interface SnapshotParticipantConceptLine {
  conceptId: string;
  ticketId: string | null;
  label: string;
  conceptType: "tax" | "discount" | "tip" | "other";
  distributionMethod: "proportional" | "equal" | "manual";
  isVat: boolean;
  amountCents: Cents;
}

export interface SnapshotParticipantManualLine {
  expenseId: string;
  ticketId: string | null;
  concept: string;
  amountCents: Cents;
}

export interface FinalizedParticipantSnapshot {
  id: string;
  participantId: string;
  displayName: string;
  colorToken: ParticipantColorToken;
  participantKind: ParticipantKind;
  participantRole: ParticipantRole;
  participantStatus: ParticipantStatus;
  explicitItemsCents: Cents;
  leftoverItemsCents: Cents;
  manualExpensesCents: Cents;
  taxesCents: Cents;
  tipsCents: Cents;
  othersCents: Cents;
  discountsCents: Cents;
  centAdjustmentCents: number;
  totalDueCents: Cents;
  itemLines: readonly SnapshotParticipantItemLine[];
  conceptLines: readonly SnapshotParticipantConceptLine[];
  manualLines: readonly SnapshotParticipantManualLine[];
}

export interface FinalizedRoomBalanceData {
  snapshotId: string;
  roomId: string;
  finalizedByParticipantId: string;
  currency: string;
  snapshotVersion: number;
  createdAt: string;
  roomGrandTotalCents: Cents;
  itemsTotalCents: Cents;
  manualExpensesTotalCents: Cents;
  taxesTotalCents: Cents;
  tipsTotalCents: Cents;
  othersTotalCents: Cents;
  discountsTotalCents: Cents;
  sumParticipantDueCents: Cents;
  reconciliationDeltaCents: Cents;
  tickets: readonly SnapshotTicketSummary[];
  concepts: readonly SnapshotConceptSummary[];
  manualExpenses: readonly SnapshotManualExpenseSummary[];
  participants: readonly FinalizedParticipantSnapshot[];
}
