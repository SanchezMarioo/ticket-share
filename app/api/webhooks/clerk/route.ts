import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import {
  parseWebhookRpcOutcome,
  processClerkWebhookEvent,
  type WebhookSyncRepo,
} from "@/features/auth/services/webhook-sync";
import { requireServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

function parseSvixTimestampMs(headerValue: string | null): number {
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.trunc(seconds * 1000);
  }
  return Date.now();
}

function createSupabaseWebhookRepo(): WebhookSyncRepo {
  const admin = createAdminSupabaseClient();

  return {
    async syncUser({ svixId, eventType, clerkUserId, eventTimestampMs, profile }) {
      const { data, error } = await admin.rpc("sync_clerk_user_from_webhook", {
        p_svix_id: svixId,
        p_event_type: eventType,
        p_clerk_user_id: clerkUserId,
        p_event_ts_ms: eventTimestampMs,
        p_email: profile.email,
        p_display_name: profile.displayName,
        p_short_name: profile.shortName,
        p_avatar_url: profile.avatarUrl,
      });

      if (error) {
        throw new Error(`Webhook user sync RPC failed (${error.code ?? "unknown"})`);
      }

      return parseWebhookRpcOutcome(data);
    },

    async deleteUser({ svixId, clerkUserId, eventTimestampMs }) {
      const { data, error } = await admin.rpc("delete_clerk_user_from_webhook", {
        p_svix_id: svixId,
        p_clerk_user_id: clerkUserId,
        p_event_ts_ms: eventTimestampMs,
      });

      if (error) {
        throw new Error(`Webhook user delete RPC failed (${error.code ?? "unknown"})`);
      }

      return parseWebhookRpcOutcome(data);
    },
  };
}

export async function POST(request: NextRequest) {
  requireServerEnv(["CLERK_WEBHOOK_SIGNING_SECRET", "SUPABASE_SERVICE_ROLE_KEY"]);

  let event: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    event = await verifyWebhook(request);
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  }

  const svixId = request.headers.get("svix-id") ?? "";
  if (!svixId.trim()) {
    return NextResponse.json({ error: "Missing svix-id header" }, { status: 400 });
  }

  const eventTimestampMs = parseSvixTimestampMs(request.headers.get("svix-timestamp"));

  try {
    const outcome = await processClerkWebhookEvent(
      {
        svixId,
        eventType: event.type,
        eventTimestampMs,
        data: event.data,
      },
      createSupabaseWebhookRepo(),
    );

    return NextResponse.json({ ok: true, status: outcome.status, applied: outcome.applied });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });
    }
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
