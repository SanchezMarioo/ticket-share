import type {
  AllocatedConceptBreakdown,
  ConceptDistributionMethod,
  ConceptInputMode,
  ConceptType,
  ManualConceptAllocationInput,
} from "@/features/balances/types/financial";
import type { Cents } from "@/features/products/types/product";

export interface RoomAdditionalConceptDetail {
  id: string;
  roomId: string;
  ticketId: string | null;
  conceptType: ConceptType;
  label: string;
  inputMode: ConceptInputMode;
  percentageValue: number | null;
  amountCents: Cents;
  distributionMethod: ConceptDistributionMethod;
  manualAllocations: ManualConceptAllocationInput[];
  createdAt: string;
  updatedAt: string;
}

export interface RoomConceptsPreviewResult {
  roomItemsTotalCents: Cents;
  globalDiscountsTotalCents: Cents;
  globalSurchargeBaseCents: Cents;
  globalTaxesTotalCents: Cents;
  globalTipsTotalCents: Cents;
  globalOthersTotalCents: Cents;
  globalNetDeltaCents: Cents;
  ticketItemsSubtotalsById: Readonly<Record<string, Cents>>;
  breakdownsByConceptId: Readonly<Record<string, AllocatedConceptBreakdown>>;
  perParticipantTotalDeltaCents: Readonly<Record<string, Cents>>;
}

export interface DraftConceptPreviewResult {
  ok: true;
  percentageBaseCents: Cents;
  resolvedAmountCents: Cents;
  unallocatedCents: Cents;
  breakdown: AllocatedConceptBreakdown;
}

export interface DraftConceptPreviewError {
  ok: false;
  percentageBaseCents: Cents;
  resolvedAmountCents: Cents;
  error: string;
}
