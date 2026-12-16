"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { DEMO_USER_PROFILE, MOCK_ROOMS } from "@/features/rooms/fixtures/mock-rooms";
import type {
  CreateSimulatedRoomInput,
  DemoParticipant,
  DemoRoom,
  DemoUserProfile,
  ParticipantColor,
  RoomStatus,
} from "@/features/rooms/types/demo-room";

export type UiSimulationMode = "normal" | "loading" | "empty" | "error";

const PARTICIPANT_COLORS: ParticipantColor[] = [
  "teal",
  "cobalt",
  "ochre",
  "plum",
  "rose",
  "cyan",
  "olive",
  "indigo",
];

function buildInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "P";
  const second = parts[1]?.[0] ?? parts[0]?.[1] ?? "";
  return `${first}${second}`.toUpperCase();
}

function slugifyRoomName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "sala-demo";
}

interface DemoWorkspaceContextValue {
  user: DemoUserProfile;
  rooms: DemoRoom[];
  uiMode: UiSimulationMode;
  setUiMode: (mode: UiSimulationMode) => void;
  getRoomById: (roomId: string) => DemoRoom | undefined;
  findRoomByCode: (code: string) => DemoRoom | undefined;
  createSimulatedRoom: (input: CreateSimulatedRoomInput) => DemoRoom;
  updateProductConsumption: (
    roomId: string,
    ticketId: string,
    productId: string,
    participantId: string,
    nextQuantity: number,
  ) => { ok: boolean; reason?: string };
  toggleParticipantFinished: (roomId: string, participantId: string) => void;
  setRoomStatus: (roomId: string, status: RoomStatus) => void;
  addSimulatedTicket: (
    roomId: string,
    payload: {
      title: string;
      merchant: string;
      itemName: string;
      quantity: number;
      priceCents: number;
    },
  ) => string;
  resetDemoData: () => void;
}

const DemoWorkspaceContext = createContext<DemoWorkspaceContextValue | null>(null);

export function DemoWorkspaceProvider({ children }: { children: ReactNode }) {
  const [rooms, setRooms] = useState<DemoRoom[]>(() => structuredClone(MOCK_ROOMS));
  const [uiMode, setUiMode] = useState<UiSimulationMode>("normal");

  const getRoomById = useCallback(
    (roomId: string) => rooms.find((room) => room.id === roomId),
    [rooms],
  );

  const findRoomByCode = useCallback(
    (code: string) => {
      const normalized = code.trim().toUpperCase();
      return rooms.find((room) => room.code.toUpperCase() === normalized);
    },
    [rooms],
  );

  const createSimulatedRoom = useCallback(
    (input: CreateSimulatedRoomInput): DemoRoom => {
      const baseSlug = slugifyRoomName(input.name);
      const uniqueSuffix = rooms.some((r) => r.id === baseSlug) ? `-${rooms.length + 1}` : "";
      const id = `${baseSlug}${uniqueSuffix}`;
      const codeNumber = 1000 + ((rooms.length * 1379 + input.name.length * 73) % 8999);

      const extraParticipants: DemoParticipant[] = input.initialParticipants
        .map((raw) => raw.trim())
        .filter((name) => name.length > 0)
        .slice(0, 7)
        .map((name, index) => ({
          id: `part-${id}-${index + 1}`,
          name,
          shortName: name.split(" ")[0] ?? name,
          initials: buildInitials(name),
          color: PARTICIPANT_COLORS[(index + 1) % PARTICIPANT_COLORS.length] ?? "cobalt",
          isFinished: false,
        }));

      const creatorParticipant: DemoParticipant = {
        id: DEMO_USER_PROFILE.id,
        name: DEMO_USER_PROFILE.name,
        shortName: "Mario (Tú)",
        initials: DEMO_USER_PROFILE.initials,
        color: DEMO_USER_PROFILE.color,
        isCurrentUser: true,
        isFinished: false,
      };

      const newRoom: DemoRoom = {
        id,
        code: `TS-${codeNumber}`,
        name: input.name.trim(),
        description:
          input.description.trim() || "Sala simulada lista para añadir el primer ticket.",
        status: "en_curso",
        accessMode: input.accessMode,
        registrationRequirement: input.registrationRequirement,
        updatedAtLabel: "Ahora mismo",
        participants: [creatorParticipant, ...extraParticipants],
        tickets: [
          {
            id: `tkt-${id}-inicial`,
            title: "Ticket de ejemplo inicial",
            merchant: "Comercio de prueba",
            dateLabel: "Hoy · Recién creada",
            taxLabel: "IVA incluido",
            taxCents: 0,
            discountCents: 0,
            tipCents: 0,
            products: [
              {
                id: `prod-${id}-1`,
                name: "Ración compartida de bienvenida",
                category: "Varios",
                note: "Ajusta las cantidades o añade más productos simulados",
                quantity: Math.max(2, extraParticipants.length + 1),
                unitPriceCents: 450,
                consumptions: {
                  [DEMO_USER_PROFILE.id]: 1,
                },
              },
            ],
          },
        ],
      };

      setRooms((prev) => [newRoom, ...prev]);
      return newRoom;
    },
    [rooms],
  );

  const updateProductConsumption = useCallback(
    (
      roomId: string,
      ticketId: string,
      productId: string,
      participantId: string,
      nextQuantity: number,
    ): { ok: boolean; reason?: string } => {
      const clamped = Math.max(0, Math.round(nextQuantity * 100) / 100);
      const targetRoom = rooms.find((r) => r.id === roomId);
      const targetTicket = targetRoom?.tickets.find((t) => t.id === ticketId);
      const targetProduct = targetTicket?.products.find((p) => p.id === productId);

      if (!targetProduct) {
        return { ok: false, reason: "Producto no encontrado en la simulación." };
      }

      const otherAssigned = Object.entries(targetProduct.consumptions).reduce(
        (acc, [pid, qty]) => (pid === participantId ? acc : acc + Math.max(0, qty)),
        0,
      );

      if (otherAssigned + clamped > targetProduct.quantity + 0.001) {
        return {
          ok: false,
          reason: `No puedes asignar más de ${targetProduct.quantity} unidades en total para "${targetProduct.name}".`,
        };
      }

      setRooms((prev) =>
        prev.map((room) => {
          if (room.id !== roomId) return room;
          return {
            ...room,
            updatedAtLabel: "Ahora mismo",
            tickets: room.tickets.map((ticket) => {
              if (ticket.id !== ticketId) return ticket;
              return {
                ...ticket,
                products: ticket.products.map((product) => {
                  if (product.id !== productId) return product;
                  const nextConsumptions = { ...product.consumptions };
                  if (clamped <= 0) {
                    delete nextConsumptions[participantId];
                  } else {
                    nextConsumptions[participantId] = clamped;
                  }
                  return {
                    ...product,
                    consumptions: nextConsumptions,
                  };
                }),
              };
            }),
          };
        }),
      );

      return { ok: true };
    },
    [rooms],
  );

  const toggleParticipantFinished = useCallback((roomId: string, participantId: string) => {
    setRooms((prev) =>
      prev.map((room) => {
        if (room.id !== roomId) return room;
        return {
          ...room,
          updatedAtLabel: "Ahora mismo",
          participants: room.participants.map((p) =>
            p.id === participantId ? { ...p, isFinished: !p.isFinished } : p,
          ),
        };
      }),
    );
  }, []);

  const setRoomStatus = useCallback((roomId: string, status: RoomStatus) => {
    setRooms((prev) =>
      prev.map((room) =>
        room.id === roomId ? { ...room, status, updatedAtLabel: "Ahora mismo" } : room,
      ),
    );
  }, []);

  const addSimulatedTicket = useCallback(
    (
      roomId: string,
      payload: {
        title: string;
        merchant: string;
        itemName: string;
        quantity: number;
        priceCents: number;
      },
    ) => {
      const newTicketId = `tkt-sim-${Date.now()}`;
      setRooms((prev) =>
        prev.map((room) => {
          if (room.id !== roomId) return room;
          return {
            ...room,
            updatedAtLabel: "Ahora mismo",
            tickets: [
              ...room.tickets,
              {
                id: newTicketId,
                title: payload.title.trim(),
                merchant: payload.merchant.trim() || payload.title.trim(),
                dateLabel: "Hoy · Añadido en demo",
                taxLabel: "IVA incluido",
                taxCents: 0,
                discountCents: 0,
                tipCents: 0,
                products: [
                  {
                    id: `prod-sim-${Date.now()}`,
                    name: payload.itemName.trim(),
                    category: "Añadido",
                    quantity: payload.quantity,
                    unitPriceCents: payload.priceCents,
                    consumptions: {},
                  },
                ],
              },
            ],
          };
        }),
      );
      return newTicketId;
    },
    [],
  );

  const resetDemoData = useCallback(() => {
    setRooms(structuredClone(MOCK_ROOMS));
    setUiMode("normal");
  }, []);

  const value = useMemo<DemoWorkspaceContextValue>(
    () => ({
      user: DEMO_USER_PROFILE,
      rooms,
      uiMode,
      setUiMode,
      getRoomById,
      findRoomByCode,
      createSimulatedRoom,
      updateProductConsumption,
      toggleParticipantFinished,
      setRoomStatus,
      addSimulatedTicket,
      resetDemoData,
    }),
    [
      rooms,
      uiMode,
      getRoomById,
      findRoomByCode,
      createSimulatedRoom,
      updateProductConsumption,
      toggleParticipantFinished,
      setRoomStatus,
      addSimulatedTicket,
      resetDemoData,
    ],
  );

  return <DemoWorkspaceContext.Provider value={value}>{children}</DemoWorkspaceContext.Provider>;
}

export function useDemoWorkspace(): DemoWorkspaceContextValue {
  const ctx = useContext(DemoWorkspaceContext);
  if (!ctx) {
    throw new Error("useDemoWorkspace debe usarse dentro de DemoWorkspaceProvider.");
  }
  return ctx;
}
