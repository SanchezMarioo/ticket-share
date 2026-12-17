import "server-only";

import { z } from "zod";
import { createAuthenticatedRepositoryDeps } from "@/features/auth/services/server-auth";
import { createGuestRoomRepository } from "@/features/rooms/repositories/guest-room-repository";
import { createSupabaseRoomRepository } from "@/features/rooms/repositories/room-repository";
import { buildGuestRoomDetailFromPayload } from "@/features/rooms/services/guest-room-service";
import { getRoomDetailService, type RoomServiceDeps } from "@/features/rooms/services/room-service";
import type { RoomDetailData } from "@/features/rooms/types/room-domain";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types/common";

export async function createServerRoomDeps(): Promise<RoomServiceDeps | null> {
  return createAuthenticatedRepositoryDeps(createSupabaseRoomRepository);
}

/**
 * Loads authenticated room detail for an already-verified internal user ID (RLS enforced).
 */
export async function loadInitialRoomDetail(
  roomId: string,
  internalUserId: string,
): Promise<ActionResult<RoomDetailData | null>> {
  const supabase = createServerSupabaseClient();
  const repo = createSupabaseRoomRepository(supabase);

  return getRoomDetailService(roomId, {
    getContext: async () => ({ internalUserId }),
    repo,
  });
}

/**
 * Loads room detail strictly for a verified HttpOnly guest session cookie.
 */
export async function loadGuestRoomDetail(
  roomId: string,
  sessionTokenHash: string,
): Promise<ActionResult<RoomDetailData | null>> {
  if (!z.string().uuid().safeParse(roomId).success) {
    return { ok: true, data: null };
  }

  try {
    const repo = createGuestRoomRepository();
    const payload = await repo.getGuestRoomDetail(sessionTokenHash, roomId);
    if (!payload) {
      return { ok: true, data: null };
    }
    return { ok: true, data: buildGuestRoomDetailFromPayload(payload) };
  } catch {
    return {
      ok: false,
      error: "No pudimos cargar el detalle de la sala para tu sesión de invitado.",
    };
  }
}
