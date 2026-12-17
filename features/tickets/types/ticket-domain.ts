import type { Cents } from "@/features/products/types/product";

export type TicketStatus = "draft" | "ocr_processing" | "active" | "ready" | "locked";

export type OcrStatus = "none" | "pending" | "completed" | "failed";

export type TicketEligibilityReason = "initial_scope" | "future_ticket_auto" | "host_override";

export interface TicketDomainEntity {
  id: string;
  roomId: string;
  title: string;
  merchantName?: string | null;
  status: TicketStatus;
  ocrStatus: OcrStatus;
  declaredTotalCents?: Cents | null;
}

export interface TicketParticipantEligibility {
  ticketId: string;
  participantId: string;
  isEligible: boolean;
  inclusionReason: TicketEligibilityReason;
}

export interface TicketItemConsumptionSummary {
  id: string;
  ticketItemId: string;
  participantId: string;
  quantity: number;
  assignmentSource: "self_assigned" | "host_assigned";
  allocationStatus: "active" | "frozen";
  updatedAt: string;
}

export interface TicketItemAllocationSummary {
  assignedQuantity: number;
  leftoverQuantity: number;
  explicitPoolCents: Cents;
  leftoverPoolCents: Cents;
  leftoverPerEligibleRangeCents: [Cents, Cents] | null;
  unassignedCents: Cents;
  participantShares: Array<{
    participantId: string;
    explicitCents: Cents;
    leftoverCents: Cents;
    totalCents: Cents;
  }>;
}

export interface TicketItemDetail {
  id: string;
  ticketId: string;
  name: string;
  note: string | null;
  unitPriceCents: Cents;
  quantity: number;
  unitOfMeasure: string;
  grossTotalCents: Cents | null;
  lineDiscountCents: Cents;
  totalPriceCents: Cents;
  promoLabel: string | null;
  displayOrder: number;
  consumptions: TicketItemConsumptionSummary[];
  allocation: TicketItemAllocationSummary;
}

export interface TicketAdditionalConceptSummary {
  id: string;
  conceptType: "tax" | "discount" | "tip" | "other";
  label: string;
  inputMode: "fixed_amount" | "percentage";
  percentageValue: number | null;
  amountCents: Cents;
  distributionMethod: "proportional" | "equal" | "manual";
  manualAllocations?: Array<{
    participantId: string;
    amountCents: Cents;
  }>;
}

export interface TicketOcrExtractionSummary {
  id: string;
  ocrProvider: string;
  extractionId: string | null;
  purpose: string | null;
  pageCount: number | null;
  isIncomplete: boolean;
  aiModel: string | null;
  confidenceScore: number | null;
  status: OcrStatus;
  errorMessage: string | null;
  warnings: string[];
  detectedCurrency: string | null;
  declaredTotalCents: Cents | null;
  pricesIncludeVat?: boolean | null;
  vatPercentage?: number | null;
  subtotalDeltaCents: Cents | null;
  extractedItemsCount: number;
  rawTextPreview: string | null;
  createdAt: string;
}

export interface TicketRevisionSummary {
  id: string;
  editedByParticipantId: string;
  changeSummary: string;
  createdAt: string;
}

export interface TicketDetailSummary {
  id: string;
  roomId: string;
  createdByParticipantId: string;
  title: string;
  merchantName: string | null;
  status: TicketStatus;
  hasPhoto: boolean;
  photoUrl: string | null;
  photoMimeType: string | null;
  photoSizeBytes: number | null;
  photoExpiresAt: string | null;
  ocrStatus: OcrStatus;
  pricesIncludeVat: boolean;
  itemsSubtotalCents: Cents;
  declaredTotalCents: Cents | null;
  createdAt: string;
  updatedAt: string;
  items: TicketItemDetail[];
  concepts: TicketAdditionalConceptSummary[];
  eligibleParticipantIds: string[];
  latestOcrExtraction: TicketOcrExtractionSummary | null;
  revisions: TicketRevisionSummary[];
}

export type SaveTicketReviewResult =
  | {
      ok: true;
      status: TicketStatus;
      deletedConsumptionsCount: number;
    }
  | {
      ok: false;
      errorType: "consumptions_exist" | "below_assigned_consumptions";
      message: string;
      consumptionsCount?: number;
      itemName?: string;
      assignedQuantity?: number;
      requestedQuantity?: number;
    };

export type DeleteTicketResult =
  | {
      ok: true;
      releasedConsumptionsCount: number;
    }
  | {
      ok: false;
      errorType: "consumptions_exist";
      message: string;
      consumptionsCount: number;
    };
