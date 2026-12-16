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
