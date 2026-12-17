import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { clerkUserPayloadSchema } from "@/features/auth/schemas/clerk-sync.schema";
import { extractClerkUserProfile } from "@/features/auth/services/clerk-profile";
import { ensureCurrentUserSyncedWithDeps } from "@/features/auth/services/jit-sync-core";
import {
  processClerkWebhookEvent,
  type WebhookSyncRepo,
} from "@/features/auth/services/webhook-sync";

function buildSvixSignedRequest(body: string, secret: string, overrideSignature?: string) {
  const svixId = "msg_test_svix_001";
  const svixTimestamp = Math.floor(Date.now() / 1000).toString();
  const rawSecret = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const toSign = `${svixId}.${svixTimestamp}.${body}`;
  const computed = crypto.createHmac("sha256", rawSecret).update(toSign).digest("base64");
  const signature = overrideSignature ?? `v1,${computed}`;

  return new Request("http://localhost:3000/api/webhooks/clerk", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": signature,
    },
    body,
  });
}

test("sincronización JIT: normaliza perfil, sincroniza usuario y evita vinculación arbitraria", async () => {
  const syncedProfiles: Array<{ email: string; displayName: string; shortName: string }> = [];

  const unauth = await ensureCurrentUserSyncedWithDeps({
    getClerkSession: async () => ({ userId: null }),
    getClerkUser: async () => null,
    syncViaRpc: async () => {
      throw new Error("No debe invocar RPC sin sesión");
    },
  });
  assert.deepEqual(unauth, { status: "unauthenticated" });

  const first = await ensureCurrentUserSyncedWithDeps({
    getClerkSession: async () => ({ userId: "user_3NbTyUJoQULH02yZnRF5NFgdMrK" }),
    getClerkUser: async () => ({
      id: "user_3NbTyUJoQULH02yZnRF5NFgdMrK",
      emailAddresses: [{ id: "idn_1", emailAddress: "ticketshare+clerk_test@example.com" }],
      primaryEmailAddressId: "idn_1",
      firstName: "TicketShare",
      lastName: "TestUser",
      imageUrl: "https://example.com/avatar.png",
    }),
    syncViaRpc: async (profile) => {
      syncedProfiles.push(profile);
      return "11111111-1111-4111-8111-111111111111";
    },
  });

  assert.equal(first.status, "synced");
  if (first.status === "synced") {
    assert.equal(first.userId, "11111111-1111-4111-8111-111111111111");
    assert.equal(first.profile.displayName, "TicketShare TestUser");
    assert.equal(first.profile.shortName, "TicketShare");
  }

  // Repetición idempotente
  const second = await ensureCurrentUserSyncedWithDeps({
    getClerkSession: async () => ({ userId: "user_3NbTyUJoQULH02yZnRF5NFgdMrK" }),
    getClerkUser: async () => ({
      id: "user_3NbTyUJoQULH02yZnRF5NFgdMrK",
      emailAddresses: [{ id: "idn_1", emailAddress: "ticketshare+clerk_test@example.com" }],
      primaryEmailAddressId: "idn_1",
      firstName: "TicketShare",
      lastName: "TestUser",
      imageUrl: null,
    }),
    syncViaRpc: async () => "11111111-1111-4111-8111-111111111111",
  });
  assert.equal(second.status, "synced");
  assert.equal(syncedProfiles.length, 1);

  // Rechaza desajuste entre sesión verificada y objeto de usuario
  await assert.rejects(
    ensureCurrentUserSyncedWithDeps({
      getClerkSession: async () => ({ userId: "user_3NbTyUJoQULH02yZnRF5NFgdMrK" }),
      getClerkUser: async () => ({
        id: "user_999DifferentUser",
        emailAddresses: [{ id: "idn_1", emailAddress: "other@example.com" }],
        primaryEmailAddressId: "idn_1",
      }),
      syncViaRpc: async () => "should-not-run",
    }),
    /mismatch/i,
  );
});

test("esquema Clerk: rechaza identificadores externos inválidos y extrae fallback seguro", () => {
  assert.throws(() =>
    clerkUserPayloadSchema.parse({
      id: "not-a-clerk-id",
      email_addresses: [{ email_address: "a@example.com" }],
    }),
  );

  const profile = extractClerkUserProfile(
    clerkUserPayloadSchema.parse({
      id: "user_ValidId123",
      email_addresses: [{ id: "e1", email_address: "persona@example.com" }],
      primary_email_address_id: "e1",
      first_name: null,
      last_name: null,
      username: null,
      image_url: "",
    }),
  );

  assert.equal(profile.displayName, "persona");
  assert.equal(profile.shortName, "persona");
  assert.equal(profile.avatarUrl, null);
});

test("webhooks Clerk: verifica firmas Svix válidas y rechaza firmas incorrectas", async () => {
  const clerkNextjsPkg = realpathSync(
    new URL("../../../node_modules/@clerk/nextjs/package.json", import.meta.url),
  );
  const clerkBackendWebhooks = createRequire(clerkNextjsPkg).resolve("@clerk/backend/webhooks");
  const { verifyWebhook } = (await import(pathToFileURL(clerkBackendWebhooks).href)) as {
    verifyWebhook: (
      request: Request,
      options?: { signingSecret?: string },
    ) => Promise<{ type: string }>;
  };

  const testSecret = "whsec_dGVzdC1zZWNyZXQtZm9yLXN2aXgtdmVyaWZpY2F0aW9u";
  const previousSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  process.env.CLERK_WEBHOOK_SIGNING_SECRET = testSecret;

  try {
    const payload = JSON.stringify({
      type: "user.created",
      data: {
        id: "user_3NbTyUJoQULH02yZnRF5NFgdMrK",
        email_addresses: [{ id: "idn_1", email_address: "ticketshare+clerk_test@example.com" }],
        primary_email_address_id: "idn_1",
        first_name: "TicketShare",
        last_name: "TestUser",
        updated_at: 1734440000000,
      },
    });

    const validReq = buildSvixSignedRequest(payload, testSecret);
    const verified = await verifyWebhook(validReq, { signingSecret: testSecret });
    assert.equal(verified.type, "user.created");

    const invalidReq = buildSvixSignedRequest(payload, testSecret, "v1,invalidSignatureBase64==");
    await assert.rejects(() => verifyWebhook(invalidReq, { signingSecret: testSecret }));

    const routeSource = readFileSync(
      new URL("../../../app/api/webhooks/clerk/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(routeSource, /@clerk\/nextjs\/webhooks/);
    assert.match(routeSource, /verifyWebhook/);
  } finally {
    if (previousSecret === undefined) {
      delete process.env.CLERK_WEBHOOK_SIGNING_SECRET;
    } else {
      process.env.CLERK_WEBHOOK_SIGNING_SECRET = previousSecret;
    }
  }
});

test("webhooks Clerk: procesa user.created, user.updated, user.deleted, duplicados y desordenados", async () => {
  const calls: string[] = [];
  const seenSvix = new Set<string>();
  const latestTs = new Map<string, number>();

  const repo: WebhookSyncRepo = {
    async syncUser({ svixId, eventType, clerkUserId, eventTimestampMs }) {
      if (seenSvix.has(svixId)) {
        return { status: "duplicate", applied: false };
      }
      seenSvix.add(svixId);
      const prev = latestTs.get(clerkUserId) ?? -1;
      if (eventTimestampMs < prev) {
        return { status: "stale_ignored", applied: false };
      }
      latestTs.set(clerkUserId, eventTimestampMs);
      calls.push(`${eventType}:${svixId}`);
      return {
        status: "synced",
        applied: true,
        userId: "22222222-2222-4222-8222-222222222222",
      };
    },
    async deleteUser({ svixId, clerkUserId, eventTimestampMs }) {
      if (seenSvix.has(svixId)) {
        return { status: "duplicate", applied: false };
      }
      seenSvix.add(svixId);
      const prev = latestTs.get(clerkUserId) ?? -1;
      if (eventTimestampMs < prev) {
        return { status: "stale_ignored", applied: false };
      }
      latestTs.set(clerkUserId, eventTimestampMs);
      calls.push(`user.deleted:${svixId}`);
      return {
        status: "deleted",
        applied: true,
        userId: "22222222-2222-4222-8222-222222222222",
      };
    },
  };

  const created = await processClerkWebhookEvent(
    {
      svixId: "msg_1",
      eventType: "user.created",
      eventTimestampMs: 1000,
      data: {
        id: "user_TestABC123",
        email_addresses: [{ id: "e1", email_address: "test@example.com" }],
        primary_email_address_id: "e1",
        first_name: "Ana",
        last_name: "López",
        updated_at: 1000,
      },
    },
    repo,
  );
  assert.equal(created.status, "synced");

  // Duplicado por svix-id
  const duplicate = await processClerkWebhookEvent(
    {
      svixId: "msg_1",
      eventType: "user.created",
      eventTimestampMs: 1000,
      data: {
        id: "user_TestABC123",
        email_addresses: [{ id: "e1", email_address: "test@example.com" }],
        primary_email_address_id: "e1",
        first_name: "Ana",
        last_name: "López",
        updated_at: 1000,
      },
    },
    repo,
  );
  assert.equal(duplicate.status, "duplicate");
  assert.equal(duplicate.applied, false);

  // Actualización más reciente
  const updated = await processClerkWebhookEvent(
    {
      svixId: "msg_2",
      eventType: "user.updated",
      eventTimestampMs: 2000,
      data: {
        id: "user_TestABC123",
        email_addresses: [{ id: "e1", email_address: "test@example.com" }],
        primary_email_address_id: "e1",
        first_name: "Ana María",
        last_name: "López",
        updated_at: 2000,
      },
    },
    repo,
  );
  assert.equal(updated.status, "synced");

  // Evento fuera de orden (timestamp anterior)
  const stale = await processClerkWebhookEvent(
    {
      svixId: "msg_3",
      eventType: "user.updated",
      eventTimestampMs: 1500,
      data: {
        id: "user_TestABC123",
        email_addresses: [{ id: "e1", email_address: "old@example.com" }],
        primary_email_address_id: "e1",
        first_name: "Viejo",
        updated_at: 1500,
      },
    },
    repo,
  );
  assert.equal(stale.status, "stale_ignored");
  assert.equal(stale.applied, false);

  // Baja lógica
  const deleted = await processClerkWebhookEvent(
    {
      svixId: "msg_4",
      eventType: "user.deleted",
      eventTimestampMs: 3000,
      data: { id: "user_TestABC123", deleted: true },
    },
    repo,
  );
  assert.equal(deleted.status, "deleted");
  assert.equal(deleted.applied, true);
  assert.deepEqual(calls, ["user.created:msg_1", "user.updated:msg_2", "user.deleted:msg_4"]);
});

test("retención 30 días y anonimización: migración SQL aplica privilegios mínimos, concurrencia y pg_cron", () => {
  const migrationSql = readFileSync(
    new URL(
      "../../../supabase/migrations/20261217000200_user_deletion_retention_anonymization.sql",
      import.meta.url,
    ),
    "utf8",
  );

  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ NULL/);
  assert.match(migrationSql, /deleted_at <= now\(\) - interval '30 days'/);
  assert.match(migrationSql, /FOR UPDATE OF u SKIP LOCKED/);
  assert.match(migrationSql, /'deleted-' \|\| u\.id::text \|\| '@anonymized\.invalid'/);
  assert.match(migrationSql, /display_name = 'Usuario eliminado'/);
  assert.match(migrationSql, /short_name = 'Eliminado'/);
  assert.match(migrationSql, /avatar_url = NULL/);
  assert.match(migrationSql, /SECURITY DEFINER[\s\S]*SET search_path = ''/);
  assert.match(
    migrationSql,
    /REVOKE ALL ON FUNCTION private\.anonymize_expired_deleted_users\(INTEGER\)\s+FROM PUBLIC, anon, authenticated/,
  );
  assert.match(migrationSql, /CREATE EXTENSION IF NOT EXISTS pg_cron/);
  assert.match(migrationSql, /cron\.schedule\(/);
});
