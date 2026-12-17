import { z } from "zod";
import {
  clerkUserDeletedPayloadSchema,
  clerkUserPayloadSchema,
  type SyncedUserProfile,
} from "@/features/auth/schemas/clerk-sync.schema";
import { extractClerkUserProfile } from "@/features/auth/services/clerk-profile";

export interface VerifiedWebhookInput {
  svixId: string;
  eventType: string;
  eventTimestampMs: number;
  data: unknown;
}

export type WebhookProcessOutcome =
  | { status: "synced" | "duplicate" | "stale_ignored"; applied: boolean; userId?: string }
  | { status: "deleted"; applied: boolean; userId?: string | null }
  | { status: "ignored"; applied: false };

const rpcOutcomeSchema = z.object({
  status: z.enum(["synced", "duplicate", "stale_ignored", "deleted"]),
  applied: z.boolean(),
  user_id: z.string().uuid().nullable().optional(),
});

export interface WebhookSyncRepo {
  syncUser: (params: {
    svixId: string;
    eventType: "user.created" | "user.updated";
    clerkUserId: string;
    eventTimestampMs: number;
    profile: SyncedUserProfile;
  }) => Promise<WebhookProcessOutcome>;
  deleteUser: (params: {
    svixId: string;
    clerkUserId: string;
    eventTimestampMs: number;
  }) => Promise<WebhookProcessOutcome>;
}

export function parseWebhookRpcOutcome(raw: unknown): WebhookProcessOutcome {
  const parsed = rpcOutcomeSchema.parse(raw);
  if (parsed.status === "deleted") {
    return {
      status: "deleted",
      applied: parsed.applied,
      userId: parsed.user_id ?? null,
    };
  }
  return {
    status: parsed.status,
    applied: parsed.applied,
    ...(parsed.user_id ? { userId: parsed.user_id } : {}),
  };
}

export async function processClerkWebhookEvent(
  input: VerifiedWebhookInput,
  repo: WebhookSyncRepo,
): Promise<WebhookProcessOutcome> {
  if (!input.svixId || input.svixId.trim() === "") {
    throw new Error("Missing svix-id header for idempotent webhook processing.");
  }

  if (input.eventType === "user.created" || input.eventType === "user.updated") {
    const payload = clerkUserPayloadSchema.parse(input.data);
    const profile = extractClerkUserProfile(payload);
    const eventTimestampMs = payload.updated_at ?? payload.created_at ?? input.eventTimestampMs;

    return repo.syncUser({
      svixId: input.svixId,
      eventType: input.eventType,
      clerkUserId: payload.id,
      eventTimestampMs,
      profile,
    });
  }

  if (input.eventType === "user.deleted") {
    const payload = clerkUserDeletedPayloadSchema.parse(input.data);
    return repo.deleteUser({
      svixId: input.svixId,
      clerkUserId: payload.id,
      eventTimestampMs: input.eventTimestampMs,
    });
  }

  return { status: "ignored", applied: false };
}
