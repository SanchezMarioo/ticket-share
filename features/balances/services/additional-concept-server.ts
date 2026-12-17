import "server-only";

import { getAuthenticatedInternalUserIdForClient } from "@/features/auth/services/server-auth";
import {
  createGuestAdditionalConceptRepository,
  createSupabaseAdditionalConceptRepository,
} from "@/features/balances/repositories/additional-concept-repository";
import type { AdditionalConceptServiceDeps } from "@/features/balances/services/additional-concept-service";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types/common";

export async function createServerAdditionalConceptDeps(): Promise<AdditionalConceptServiceDeps | null> {
  const supabase = createServerSupabaseClient();
  const internalUserId = await getAuthenticatedInternalUserIdForClient(supabase);
  if (!internalUserId) {
    return null;
  }

  const repo = createSupabaseAdditionalConceptRepository(supabase);
  return {
    getContext: async () => ({ internalUserId }),
    repo: {
      upsertAdditionalConcept: (input) => repo.upsertAdditionalConcept(input),
      deleteAdditionalConcept: (conceptId) => repo.deleteAdditionalConcept(conceptId),
    },
  };
}

export async function loadRoomAdditionalConceptsForRegisteredUser(
  roomId: string,
): Promise<ActionResult<RoomAdditionalConceptDetail[]>> {
  const supabase = createServerSupabaseClient();
  const internalUserId = await getAuthenticatedInternalUserIdForClient(supabase);
  if (!internalUserId) {
    return { ok: false, error: "Debes iniciar sesión para consultar los conceptos adicionales." };
  }

  const repo = createSupabaseAdditionalConceptRepository(supabase);
  try {
    const concepts = await repo.listRoomAdditionalConcepts(roomId);
    return { ok: true, data: concepts };
  } catch {
    return { ok: false, error: "No pudimos cargar los conceptos adicionales de la sala." };
  }
}

export async function loadRoomAdditionalConceptsForGuestSession(
  sessionTokenHash: string,
  roomId: string,
): Promise<ActionResult<RoomAdditionalConceptDetail[]>> {
  const guestRepo = createGuestAdditionalConceptRepository();
  try {
    const concepts = await guestRepo.listGuestRoomAdditionalConcepts(sessionTokenHash, roomId);
    return { ok: true, data: concepts };
  } catch {
    return { ok: false, error: "No pudimos cargar los conceptos adicionales para tu sesión." };
  }
}
