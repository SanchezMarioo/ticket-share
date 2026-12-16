export type RoomStatus = "abierta" | "pendiente_revision" | "bloqueada" | "finalizada";

export type RoomAccessMode = "abierta" | "por_codigo" | "solo_invitacion";

export type RoomRegistrationRequirement = "opcional" | "obligatorio";

export interface RoomDomainEntity {
  id: string;
  hostUserId: string;
  roomCode: string;
  name: string;
  description?: string | null;
  status: RoomStatus;
  /** ISO 4217 3-letter currency code (single currency per room; no FX conversion). */
  currency: string;
  accessMode: RoomAccessMode;
  registrationRequirement: RoomRegistrationRequirement;
  isDiscoverable: boolean;
}

/**
 * Checks Rule 15: locked and finalized rooms do not accept operational edits.
 */
export function isRoomMutableStatus(status: RoomStatus): boolean {
  return status === "abierta" || status === "pendiente_revision";
}
