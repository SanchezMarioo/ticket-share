import type { ParticipantColorToken } from "@/features/profile/schemas/profile.schema";
import type { LeftHandlingStrategy } from "@/features/consumptions/types/consumption";

export type ConfirmationStatus = "pending" | "confirmed";
export type ParticipantKind = "registered" | "guest" | "managed";
export type ParticipantRole = "host" | "participant";
export type ParticipantStatus = "active" | "left" | "removed";
export type TicketParticipationScope = "all_existing_and_future" | "future_only";

export type { LeftHandlingStrategy, ParticipantColorToken };
