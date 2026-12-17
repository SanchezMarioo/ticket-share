import "server-only";

import { createAuthenticatedRepositoryDeps } from "@/features/auth/services/server-auth";
import { createSupabaseParticipantRepository } from "@/features/participants/repositories/participant-repository";
import type { ParticipantServiceDeps } from "@/features/participants/services/participant-service";

export async function createServerParticipantDeps(): Promise<ParticipantServiceDeps | null> {
  return createAuthenticatedRepositoryDeps(createSupabaseParticipantRepository);
}
