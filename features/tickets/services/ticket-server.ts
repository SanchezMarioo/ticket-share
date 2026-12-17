import "server-only";

import { createAuthenticatedRepositoryDeps } from "@/features/auth/services/server-auth";
import {
  createSupabaseTicketRepository,
  createTicketAdminOcrAndGuestRepository,
} from "@/features/tickets/repositories/ticket-repository";
import type { TicketServiceDeps } from "@/features/tickets/services/ticket-service";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types/common";

export async function createServerTicketDeps(): Promise<TicketServiceDeps | null> {
  return createAuthenticatedRepositoryDeps(createSupabaseTicketRepository);
}

export async function loadRoomTicketsForRegisteredUser(
  roomId: string,
  isHost: boolean,
): Promise<ActionResult<TicketDetailSummary[]>> {
  try {
    const supabase = createServerSupabaseClient();
    const repo = createSupabaseTicketRepository(supabase);
    const tickets = await repo.listRoomTickets(roomId, isHost);
    return { ok: true, data: tickets };
  } catch {
    return {
      ok: false,
      error: "No pudimos cargar los tickets de la sala.",
    };
  }
}

export async function loadRoomTicketsForGuestSession(
  sessionTokenHash: string,
  roomId: string,
): Promise<ActionResult<TicketDetailSummary[]>> {
  try {
    const adminRepo = createTicketAdminOcrAndGuestRepository();
    const tickets = await adminRepo.getGuestRoomTickets(sessionTokenHash, roomId);
    return { ok: true, data: tickets };
  } catch {
    return {
      ok: false,
      error: "No pudimos cargar los tickets publicados para tu sesión de invitado.",
    };
  }
}
