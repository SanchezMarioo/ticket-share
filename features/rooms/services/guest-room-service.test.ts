import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  isPrivateAppPath,
  isPublicRoomEntryPath,
  isRoomSessionCapablePath,
} from "@/features/auth/services/auth-routes";
import type { GuestRoomRepository } from "@/features/rooms/repositories/guest-room-repository";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import {
  buildGuestRoomDetailFromPayload,
  joinRoomAsGuestService,
  resolvePublicRoomEntryService,
  type GuestRoomServiceDeps,
} from "@/features/rooms/services/guest-room-service";
import { verifyTurnstileToken } from "@/lib/security/turnstile";

const ROOM_ID = "33333333-3333-4333-8333-333333333333";
const HOST_USER_ID = "11111111-1111-4111-8111-111111111111";
const GUEST_ID = "44444444-4444-4444-8444-444444444444";
const GUEST_RP_ID = "55555555-5555-4555-8555-555555555555";

function makeGuestDeps(
  repoOverrides: Partial<
    Pick<GuestRoomRepository, "resolveRoomEntryPublic" | "joinRoomAsGuest">
  > = {},
  turnstileOk = true,
  existingSessionTokenHash: string | null = null,
): GuestRoomServiceDeps {
  return {
    repo: {
      resolveRoomEntryPublic: async () => ({
        resolved: true,
        access_mode: "abierta",
        registration_requirement: "opcional",
        requires_pin: false,
        is_immutable: false,
      }),
      joinRoomAsGuest: async () => ({
        ok: true,
        room_id: ROOM_ID,
        guest_identity_id: GUEST_ID,
        participant_id: GUEST_RP_ID,
        already_member: false,
        reused_session: false,
      }),
      ...repoOverrides,
    },
    verifyTurnstile: async () =>
      turnstileOk
        ? { ok: true }
        : { ok: false, reason: "verification_failed", error: "CAPTCHA inválido" },
    generateSessionSecret: () => "super-secret-guest-token-value-123456",
    hashSessionSecret: (secret) => crypto.createHash("sha256").update(secret).digest("hex"),
    existingSessionTokenHash,
    now: () => Date.UTC(2026, 11, 17, 12, 0, 0),
  };
}

describe("auth-routes para acceso público /rooms/join", () => {
  it("permite /rooms/join sin sesión Clerk manteniendo protegidas /dashboard, /rooms/new y /rooms/[roomId]", () => {
    assert.equal(isPublicRoomEntryPath("/rooms/join"), true);
    assert.equal(isPrivateAppPath("/rooms/join"), false);
    assert.equal(isRoomSessionCapablePath("/rooms/join"), false);

    assert.equal(isPrivateAppPath("/dashboard"), true);
    assert.equal(isPrivateAppPath("/rooms/new"), true);
    assert.equal(isPrivateAppPath(`/rooms/${ROOM_ID}`), true);
    assert.equal(isRoomSessionCapablePath(`/rooms/${ROOM_ID}`), true);
    assert.equal(isRoomSessionCapablePath(`/rooms/${ROOM_ID}/balance`), true);
  });
});

describe("verifyTurnstileToken", () => {
  it("rechaza falta de clave, falta de token o fallo de verificación y valida éxito en servidor", async () => {
    const noSecret = await verifyTurnstileToken({
      token: "tok",
      secretKey: "",
    });
    assert.equal(noSecret.ok, false);
    assert.equal(noSecret.reason, "not_configured");

    const noToken = await verifyTurnstileToken({
      token: "   ",
      secretKey: "1x0000000000000000000000000000000AA",
    });
    assert.equal(noToken.ok, false);
    assert.equal(noToken.reason, "missing_token");

    const failedVerify = await verifyTurnstileToken({
      token: "bad-token",
      secretKey: "1x0000000000000000000000000000000AA",
      fetchImpl: async () =>
        new Response(JSON.stringify({ success: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });
    assert.equal(failedVerify.ok, false);
    assert.equal(failedVerify.reason, "verification_failed");

    let capturedBody = "";
    const okVerify = await verifyTurnstileToken({
      token: "valid-token",
      remoteIp: "203.0.113.10",
      secretKey: "1x0000000000000000000000000000000AA",
      fetchImpl: async (_url, init) => {
        capturedBody = String(init?.body ?? "");
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    assert.equal(okVerify.ok, true);
    assert.match(capturedBody, /response=valid-token/);
    assert.match(capturedBody, /remoteip=203.0.113.10/);

    const devBypass = await verifyTurnstileToken({
      token: null,
      secretKey: "",
      nodeEnv: "development",
    });
    assert.equal(devBypass.ok, true);
    assert.equal(devBypass.bypassedInDevelopment, true);

    const prodEnforced = await verifyTurnstileToken({
      token: null,
      secretKey: "",
      nodeEnv: "production",
    });
    assert.equal(prodEnforced.ok, false);
    assert.equal(prodEnforced.reason, "not_configured");
  });
});

describe("resolvePublicRoomEntryService", () => {
  it("resuelve salas opcionales y obligatorias sin exponer roomId y comunica errores de invitación", async () => {
    const optRes = await resolvePublicRoomEntryService(
      { roomCode: "FC662F7E" },
      makeGuestDeps().repo,
    );
    assert.equal(optRes.ok, true);
    if (optRes.ok) {
      assert.equal(optRes.data.registrationRequirement, "opcional");
      assert.equal("roomId" in optRes.data, false);
    }

    const reqRes = await resolvePublicRoomEntryService(
      { roomCode: "FC662F7E" },
      {
        resolveRoomEntryPublic: async () => ({
          resolved: true,
          access_mode: "por_codigo",
          registration_requirement: "obligatorio",
          requires_pin: true,
          is_immutable: false,
        }),
      },
    );
    assert.equal(reqRes.ok, true);
    if (reqRes.ok) {
      assert.equal(reqRes.data.registrationRequirement, "obligatorio");
      assert.equal(reqRes.data.requiresPin, true);
    }

    for (const [reason, expectedPattern] of [
      ["invitation_revoked", /revocada/i],
      ["invitation_expired", /caducado/i],
      ["invitation_exhausted", /límite de usos/i],
      ["not_available", /no encontramos/i],
    ] as const) {
      const errRes = await resolvePublicRoomEntryService(
        reason === "not_available"
          ? { roomCode: "INVALID1" }
          : { invitationToken: "token-invitacion-largo-123456" },
        {
          resolveRoomEntryPublic: async () => ({ resolved: false, reason }),
        },
      );
      assert.equal(errRes.ok, false);
      if (!errRes.ok) {
        assert.match(errRes.error, expectedPattern);
      }
    }
  });
});

describe("joinRoomAsGuestService", () => {
  it("exige CAPTCHA en servidor antes de invocar la RPC y envía solo el hash SHA-256 de sesión", async () => {
    let rpcCalled = false;
    const blockedByCaptcha = await joinRoomAsGuestService(
      {
        roomCode: "FC662F7E",
        displayName: "Laura Martín",
        turnstileToken: "invalid",
      },
      makeGuestDeps(
        {
          joinRoomAsGuest: async () => {
            rpcCalled = true;
            return {
              ok: true,
              room_id: ROOM_ID,
              guest_identity_id: GUEST_ID,
              participant_id: GUEST_RP_ID,
              already_member: false,
              reused_session: false,
            };
          },
        },
        false,
      ),
    );
    assert.equal(blockedByCaptcha.ok, false);
    assert.equal(rpcCalled, false);

    let sentHash = "";
    const okJoin = await joinRoomAsGuestService(
      {
        roomCode: "FC662F7E",
        displayName: "Laura Martín",
        avatarColor: "teal",
        ticketScope: "future_only",
        turnstileToken: "valid-token",
      },
      makeGuestDeps({
        joinRoomAsGuest: async (params) => {
          sentHash = params.newSessionTokenHash;
          assert.notEqual(params.newSessionTokenHash, "super-secret-guest-token-value-123456");
          return {
            ok: true,
            room_id: ROOM_ID,
            guest_identity_id: GUEST_ID,
            participant_id: GUEST_RP_ID,
            already_member: false,
            reused_session: false,
          };
        },
      }),
    );

    assert.equal(okJoin.ok, true);
    if (okJoin.ok) {
      assert.equal(okJoin.data.outcome.status, "joined");
      assert.equal(okJoin.data.newSessionSecret, "super-secret-guest-token-value-123456");
      const expectedHash = crypto
        .createHash("sha256")
        .update("super-secret-guest-token-value-123456")
        .digest("hex");
      assert.equal(sentHash, expectedHash);
    }
  });

  it("gestiona PIN incorrecto, bloqueo temporal, salas obligatorias, expulsión y reutilización idempotente de sesión", async () => {
    const pinInvalid = await joinRoomAsGuestService(
      {
        roomCode: "FC662F7E",
        pinSecret: "0000",
        displayName: "Laura",
        turnstileToken: "ok",
      },
      makeGuestDeps({
        joinRoomAsGuest: async () => ({ ok: false, error: "invalid_pin", failed_attempts: 3 }),
      }),
    );
    assert.equal(pinInvalid.ok, true);
    if (pinInvalid.ok) {
      assert.deepEqual(pinInvalid.data.outcome, { status: "pin_invalid", failedAttempts: 3 });
      assert.equal(pinInvalid.data.newSessionSecret, null);
    }

    const mandatoryRoom = await joinRoomAsGuestService(
      {
        roomCode: "FC662F7E",
        displayName: "Laura",
        turnstileToken: "ok",
      },
      makeGuestDeps({
        joinRoomAsGuest: async () => {
          throw new RoomRepositoryError("This room requires a registered account", "42501");
        },
      }),
    );
    assert.equal(mandatoryRoom.ok, false);
    if (!mandatoryRoom.ok) {
      assert.match(mandatoryRoom.error, /cuenta registrada/i);
    }

    const removedGuest = await joinRoomAsGuestService(
      {
        roomCode: "FC662F7E",
        displayName: "Laura",
        turnstileToken: "ok",
      },
      makeGuestDeps({
        joinRoomAsGuest: async () => {
          throw new RoomRepositoryError("Participant was removed from this room", "42501");
        },
      }),
    );
    assert.equal(removedGuest.ok, false);
    if (!removedGuest.ok) {
      assert.match(removedGuest.error, /expulsado/i);
    }

    const reused = await joinRoomAsGuestService(
      {
        roomCode: "FC662F7E",
        displayName: "Laura",
        turnstileToken: "ok",
      },
      makeGuestDeps(
        {
          joinRoomAsGuest: async () => ({
            ok: true,
            room_id: ROOM_ID,
            guest_identity_id: GUEST_ID,
            participant_id: GUEST_RP_ID,
            already_member: true,
            reused_session: true,
          }),
        },
        true,
        "a".repeat(64),
      ),
    );
    assert.equal(reused.ok, true);
    if (reused.ok) {
      assert.equal(reused.data.newSessionSecret, null);
      assert.deepEqual(reused.data.outcome, {
        status: "joined",
        roomId: ROOM_ID,
        alreadyMember: true,
      });
    }
  });

  it("construye el detalle de sala para invitado identificando solo su propia participación", () => {
    const now = "2026-12-17T12:00:00.000Z";
    const detail = buildGuestRoomDetailFromPayload({
      guest_identity_id: GUEST_ID,
      room: {
        id: ROOM_ID,
        host_user_id: HOST_USER_ID,
        room_code: "FC662F7E",
        name: "Cena Opcional",
        description: null,
        status: "abierta",
        currency: "EUR",
        access_mode: "abierta",
        registration_requirement: "opcional",
        is_discoverable: true,
        created_at: now,
        updated_at: now,
        last_activity_at: now,
        locked_at: null,
        finished_at: null,
      },
      participants: [
        {
          id: "66666666-6666-4666-8666-666666666666",
          room_id: ROOM_ID,
          participant_kind: "registered",
          user_id: HOST_USER_ID,
          guest_identity_id: null,
          role: "host",
          status: "active",
          display_name: "Anfi",
          short_name: "Anfi",
          color_token: "cobalt",
          avatar_url: null,
          ticket_participation_scope: "all_existing_and_future",
          confirmation_status: "pending",
          confirmed_at: null,
          confirmation_invalidated_at: null,
          left_handling_strategy: null,
          joined_at: now,
          left_at: null,
        },
        {
          id: GUEST_RP_ID,
          room_id: ROOM_ID,
          participant_kind: "guest",
          user_id: null,
          guest_identity_id: GUEST_ID,
          role: "participant",
          status: "active",
          display_name: "Laura Martín",
          short_name: "Laura",
          color_token: "teal",
          avatar_url: null,
          ticket_participation_scope: "all_existing_and_future",
          confirmation_status: "pending",
          confirmed_at: null,
          confirmation_invalidated_at: null,
          left_handling_strategy: null,
          joined_at: now,
          left_at: null,
        },
      ],
      events: [],
    });

    assert.ok(detail);
    assert.equal(detail.currentParticipant.id, GUEST_RP_ID);
    assert.equal(detail.currentParticipant.isCurrentUser, true);
    assert.equal(detail.invitations.length, 0);
  });
});
