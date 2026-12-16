export type ParticipantColor =
  "teal" | "cobalt" | "ochre" | "plum" | "rose" | "cyan" | "olive" | "indigo";

export type RoomStatus = "en_curso" | "pendiente_revision" | "completada";

export type RoomAccessMode = "abierta" | "por_codigo" | "solo_invitacion";

export type RoomRegistrationRequirement = "opcional" | "obligatorio";

export interface DemoParticipant {
  id: string;
  name: string;
  shortName: string;
  initials: string;
  color: ParticipantColor;
  isCurrentUser?: boolean;
  isFinished: boolean;
}

export interface DemoProduct {
  id: string;
  name: string;
  category: string;
  note?: string;
  quantity: number;
  unitPriceCents: number;
  /** Units consumed per participant ID (supports integers and 0.5 portions). */
  consumptions: Record<string, number>;
}

export interface DemoTicket {
  id: string;
  title: string;
  merchant: string;
  dateLabel: string;
  taxLabel: string;
  taxCents: number;
  discountLabel?: string;
  discountCents: number;
  tipCents: number;
  products: DemoProduct[];
}

export interface DemoRoom {
  id: string;
  code: string;
  name: string;
  description: string;
  status: RoomStatus;
  accessMode: RoomAccessMode;
  registrationRequirement: RoomRegistrationRequirement;
  updatedAtLabel: string;
  participants: DemoParticipant[];
  tickets: DemoTicket[];
}

export interface CreateSimulatedRoomInput {
  name: string;
  description: string;
  accessMode: RoomAccessMode;
  registrationRequirement: RoomRegistrationRequirement;
  initialParticipants: string[];
}

export interface DemoUserProfile {
  id: string;
  name: string;
  email: string;
  initials: string;
  handle: string;
  color: ParticipantColor;
}
