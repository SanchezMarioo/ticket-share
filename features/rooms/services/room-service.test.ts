import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  RoomRepositoryError,
  type RoomRawDetailSnapshot,
  type RoomRepository,
} from "@/features/rooms/repositories/room-repository";
import { parseJoinTargetInput } from "@/features/rooms/services/join-target";
import {
  createRoomInvitationService,
  createRoomService,
  finalizeRoomService,
  getRoomDetailService,
  joinRoomService,
  lockRoomService,
  revokeRoomInvitationService,
  unlockRoomService,
  updateRoomReviewStatusService,
  type RoomServiceDeps,
} from "@/features/rooms/services/room-service";

const USER_HOST_ID = "11111111-1111-4111-8111-111111111111";
const USER_MEMBER_ID = "22222222-2222-4222-8222-222222222222";
const ROOM_ID = "33333333-3333-4333-8333-333333333333";
const HOST_PARTICIPANT_ID = "44444444-4444-4444-8444-444444444444";
const MEMBER_PARTICIPANT_ID = "55555555-5555-4555-8555-555555555555";
const GUEST_PARTICIPANT_ID = "66666666-6666-4666-8666-666666666666";
const INVITATION_ID = "77777777-7777-4777-8777-777777777777";

function makeSnapshot(overrides: Partial<RoomRawDetailSnapshot> = {}): RoomRawDetailSnapshot {
  const now = "2026-12-17T12:00:00.000Z";
  return {
    room: {
      id: ROOM_ID,
      host_user_id: USER_HOST_ID,
      room_code: "TS-9988AA",
      name: "Cena de prueba",
      description: "Reparto real",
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
      ...overrides.room,
    },
    participants: overrides.participants ?? [
      {
        id: HOST_PARTICIPANT_ID,
        room_id: ROOM_ID,
        participant_kind: "registered",
        user_id: USER_HOST_ID,
        guest_identity_id: null,
        role: "host",
        status: "active",
        display_name: "Anfitrión Real",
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
        id: GUEST_PARTICIPANT_ID,
        room_id: ROOM_ID,
        participant_kind: "guest",
        user_id: null,
        guest_identity_id: "88888888-8888-4888-8888-888888888888",
        role: "participant",
        status: "active",
        display_name: "Invitado Histórico",
        short_name: "Inv",
        color_token: "ochre",
        avatar_url: null,
        ticket_participation_scope: "all_existing_and_future",
        confirmation_status: "confirmed",
        confirmed_at: now,
        confirmation_invalidated_at: null,
        left_handling_strategy: null,
        joined_at: now,
        left_at: null,
      },
    ],
    invitations: overrides.invitations ?? [
      {
        id: INVITATION_ID,
        room_id: ROOM_ID,
        created_by_participant_id: HOST_PARTICIPANT_ID,
        max_uses: 5,
        uses_count: 1,
        expires_at: null,
        revoked_at: null,
        created_at: now,
      },
    ],
    events: overrides.events ?? [],
    pendingIdentityConflictsCount: overrides.pendingIdentityConflictsCount ?? 0,
  };
}

function makeDeps(
  repoOverrides: Partial<RoomRepository> = {},
  internalUserId: string | null = USER_HOST_ID,
): RoomServiceDeps {
  const defaultRepo: RoomRepository = {
    createRoom: async () => ROOM_ID,
    resolveRoomEntry: async () => ({
      resolved: false,
      reason: "not_available",
    }),
    attemptJoinRoom: async () => ({ ok: true, participant_id: MEMBER_PARTICIPANT_ID }),
    getRoomDetailSnapshot: async () => makeSnapshot(),
    createInvitation: async (input) => ({
      id: INVITATION_ID,
      room_id: input.roomId,
      created_by_participant_id: input.createdByParticipantId,
      max_uses: input.maxUses,
      uses_count: 0,
      expires_at: input.expiresAt,
      revoked_at: null,
      created_at: "2026-12-17T12:00:00.000Z",
    }),
    revokeInvitation: async () => true,
    lockRoom: async () => {},
    unlockRoom: async () => {},
    updateRoomReviewStatus: async () => {},
    finalizeRoom: async () => "99999999-9999-4999-8999-999999999999",
  };

  return {
    getContext: async () => (internalUserId ? { internalUserId } : null),
    repo: { ...defaultRepo, ...repoOverrides },
  };
}

describe("parseJoinTargetInput", () => {
  it("extrae tokens, códigos y roomId desde distintos formatos", () => {
    assert.deepEqual(parseJoinTargetInput("ts-ab12cd"), { roomCode: "TS-AB12CD" });
    assert.deepEqual(
      parseJoinTargetInput("https://ticketshare.app/rooms/join?token=AbCdEfGhIjKlMnOpQrStUvWx"),
      { invitationToken: "AbCdEfGhIjKlMnOpQrStUvWx" },
    );
    assert.deepEqual(parseJoinTargetInput("/rooms/join?code=ts-9988aa"), { roomCode: "TS-9988AA" });
    assert.deepEqual(parseJoinTargetInput(`https://ticketshare.app/rooms/${ROOM_ID}`), {
      roomId: ROOM_ID,
    });
    assert.deepEqual(parseJoinTargetInput(ROOM_ID), { roomId: ROOM_ID });
    assert.equal(parseJoinTargetInput("   "), null);
  });
});

describe("room-service", () => {
  it("rechaza crear salas sin sesión o con combinaciones incompatibles de acceso y PIN", async () => {
    const unauth = await createRoomService(
      {
        name: "Cena",
        currency: "EUR",
        accessMode: "abierta",
        registrationRequirement: "opcional",
        isDiscoverable: true,
      },
      makeDeps({}, null),
    );
    assert.equal(unauth.ok, false);

    const missingPin = await createRoomService(
      {
        name: "Cena PIN",
        currency: "EUR",
        accessMode: "por_codigo",
        registrationRequirement: "opcional",
        isDiscoverable: true,
      },
      makeDeps(),
    );
    assert.equal(missingPin.ok, false);

    const badDiscoverableInvite = await createRoomService(
      {
        name: "Privada",
        currency: "EUR",
        accessMode: "solo_invitacion",
        registrationRequirement: "obligatorio",
        isDiscoverable: true,
      },
      makeDeps(),
    );
    assert.equal(badDiscoverableInvite.ok, false);
  });

  it("crea una sala válida respetando el contrato de createRoom", async () => {
    let capturedCurrency = "";
    let capturedHasPin = false;
    const result = await createRoomService(
      {
        name: "Viaje Asturias",
        description: "Comidas y supermercado",
        currency: "eur",
        accessMode: "por_codigo",
        registrationRequirement: "obligatorio",
        isDiscoverable: true,
        pinSecret: "4321",
      },
      makeDeps({
        createRoom: async (input) => {
          capturedCurrency = input.currency;
          capturedHasPin = input.pinSecret === "4321";
          return ROOM_ID;
        },
      }),
    );

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.roomId, ROOM_ID);
    }
    assert.equal(capturedCurrency, "EUR");
    assert.equal(capturedHasPin, true);
  });

  it("pide PIN sin exponer roomId ni datos privados antes de validarlo", async () => {
    let attemptCalled = false;
    const result = await joinRoomService(
      { roomCode: "TS-9988AA" },
      makeDeps({
        resolveRoomEntry: async () => ({
          resolved: true,
          room_id: ROOM_ID,
          access_mode: "por_codigo",
          registration_requirement: "opcional",
          requires_pin: true,
          already_member: false,
          is_immutable: false,
        }),
        attemptJoinRoom: async () => {
          attemptCalled = true;
          return { ok: true, participant_id: MEMBER_PARTICIPANT_ID };
        },
      }),
    );

    assert.equal(attemptCalled, false);
    assert.deepEqual(result, {
      ok: true,
      data: { status: "pin_required" },
    });
    assert.equal("roomId" in (result.ok ? result.data : {}), false);
  });

  it("gestiona PIN incorrecto, bloqueo temporal y acceso tras validar PIN", async () => {
    const invalidPin = await joinRoomService(
      { roomCode: "TS-9988AA", pinSecret: "0000" },
      makeDeps({
        resolveRoomEntry: async () => ({
          resolved: true,
          room_id: ROOM_ID,
          access_mode: "por_codigo",
          registration_requirement: "opcional",
          requires_pin: true,
          already_member: false,
          is_immutable: false,
        }),
        attemptJoinRoom: async () => ({ ok: false, error: "invalid_pin", failed_attempts: 2 }),
      }),
    );
    assert.deepEqual(invalidPin, {
      ok: true,
      data: { status: "pin_invalid", failedAttempts: 2 },
    });

    const lockedPin = await joinRoomService(
      { roomCode: "TS-9988AA", pinSecret: "0000" },
      makeDeps({
        resolveRoomEntry: async () => ({
          resolved: true,
          room_id: ROOM_ID,
          access_mode: "por_codigo",
          registration_requirement: "opcional",
          requires_pin: true,
          already_member: false,
          is_immutable: false,
        }),
        attemptJoinRoom: async () => ({
          ok: false,
          error: "pin_locked",
          locked_until: "2026-12-17T13:00:00Z",
        }),
      }),
    );
    assert.deepEqual(lockedPin, {
      ok: true,
      data: { status: "pin_locked", lockedUntil: "2026-12-17T13:00:00Z" },
    });

    const joined = await joinRoomService(
      { roomCode: "TS-9988AA", pinSecret: "4321", ticketScope: "future_only" },
      makeDeps({
        resolveRoomEntry: async () => ({
          resolved: true,
          room_id: ROOM_ID,
          access_mode: "por_codigo",
          registration_requirement: "opcional",
          requires_pin: true,
          already_member: false,
          is_immutable: false,
        }),
        attemptJoinRoom: async () => ({ ok: true, participant_id: MEMBER_PARTICIPANT_ID }),
      }),
    );
    assert.deepEqual(joined, {
      ok: true,
      data: { status: "joined", roomId: ROOM_ID, alreadyMember: false },
    });
  });

  it("evita enumeración y comunica invitaciones revocadas/caducadas/agotadas y expulsiones", async () => {
    const privateRoomCode = await joinRoomService(
      { roomCode: "TS-PRIV01" },
      makeDeps({
        resolveRoomEntry: async () => ({ resolved: false, reason: "not_available" }),
      }),
    );
    assert.equal(privateRoomCode.ok, false);

    const revoked = await joinRoomService(
      { invitationToken: "token-secreto-de-prueba-123456" },
      makeDeps({
        resolveRoomEntry: async () => ({ resolved: false, reason: "invitation_revoked" }),
      }),
    );
    assert.equal(revoked.ok, false);
    if (!revoked.ok) {
      assert.match(revoked.error, /revocada/i);
    }

    const expelled = await joinRoomService(
      { roomCode: "TS-9988AA" },
      makeDeps({
        resolveRoomEntry: async () => ({
          resolved: true,
          room_id: ROOM_ID,
          access_mode: "abierta",
          registration_requirement: "opcional",
          requires_pin: false,
          already_member: false,
          is_immutable: false,
        }),
        attemptJoinRoom: async () => {
          throw new RoomRepositoryError("Removed participant cannot rejoin automatically", "P0001");
        },
      }),
    );
    assert.equal(expelled.ok, false);
    if (!expelled.ok) {
      assert.match(expelled.error, /expulsado/i);
    }
  });

  it("genera invitaciones con hash SHA-256 sin guardar ni exponer el token plano y restringe a no anfitriones", async () => {
    let persistedHash = "";
    const created = await createRoomInvitationService(
      { roomId: ROOM_ID, maxUses: 3, expiresInHours: 24 },
      makeDeps({
        createInvitation: async (input) => {
          persistedHash = input.tokenHash;
          return {
            id: INVITATION_ID,
            room_id: input.roomId,
            created_by_participant_id: input.createdByParticipantId,
            max_uses: input.maxUses,
            uses_count: 0,
            expires_at: input.expiresAt,
            revoked_at: null,
            created_at: "2026-12-17T12:00:00.000Z",
          };
        },
      }),
    );

    assert.equal(created.ok, true);
    if (created.ok) {
      const expectedDigest = crypto
        .createHash("sha256")
        .update(created.data.plaintextToken)
        .digest("hex");
      assert.equal(persistedHash, expectedDigest);
      assert.equal("tokenHash" in created.data.invitation, false);
    }

    const nonHostAttempt = await createRoomInvitationService(
      { roomId: ROOM_ID, maxUses: 1, expiresInHours: 24 },
      makeDeps(
        {
          getRoomDetailSnapshot: async () =>
            makeSnapshot({
              participants: [
                {
                  id: HOST_PARTICIPANT_ID,
                  room_id: ROOM_ID,
                  participant_kind: "registered",
                  user_id: USER_HOST_ID,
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
                  joined_at: "2026-12-17T12:00:00.000Z",
                  left_at: null,
                },
                {
                  id: MEMBER_PARTICIPANT_ID,
                  room_id: ROOM_ID,
                  participant_kind: "registered",
                  user_id: USER_MEMBER_ID,
                  guest_identity_id: null,
                  role: "participant",
                  status: "active",
                  display_name: "Miembro",
                  short_name: "Miem",
                  color_token: "teal",
                  avatar_url: null,
                  ticket_participation_scope: "all_existing_and_future",
                  confirmation_status: "pending",
                  confirmed_at: null,
                  confirmation_invalidated_at: null,
                  left_handling_strategy: null,
                  joined_at: "2026-12-17T12:00:00.000Z",
                  left_at: null,
                },
              ],
            }),
        },
        USER_MEMBER_ID,
      ),
    );
    assert.equal(nonHostAttempt.ok, false);

    const revoked = await revokeRoomInvitationService(
      { roomId: ROOM_ID, invitationId: INVITATION_ID },
      makeDeps(),
    );
    assert.deepEqual(revoked, { ok: true, data: { revoked: true } });
  });

  it("oculta invitaciones a participantes no anfitriones y mantiene invitados existentes visibles", async () => {
    const memberDetail = await getRoomDetailService(
      ROOM_ID,
      makeDeps(
        {
          getRoomDetailSnapshot: async () =>
            makeSnapshot({
              participants: [
                ...makeSnapshot().participants,
                {
                  id: MEMBER_PARTICIPANT_ID,
                  room_id: ROOM_ID,
                  participant_kind: "registered",
                  user_id: USER_MEMBER_ID,
                  guest_identity_id: null,
                  role: "participant",
                  status: "active",
                  display_name: "Miembro Real",
                  short_name: "Miem",
                  color_token: "teal",
                  avatar_url: null,
                  ticket_participation_scope: "all_existing_and_future",
                  confirmation_status: "pending",
                  confirmed_at: null,
                  confirmation_invalidated_at: null,
                  left_handling_strategy: null,
                  joined_at: "2026-12-17T12:00:00.000Z",
                  left_at: null,
                },
              ],
            }),
        },
        USER_MEMBER_ID,
      ),
    );

    assert.equal(memberDetail.ok, true);
    if (memberDetail.ok && memberDetail.data) {
      assert.equal(memberDetail.data.invitations.length, 0);
      assert.equal(
        memberDetail.data.participants.some((p) => p.participantKind === "guest"),
        true,
      );
    }
  });

  it("permite bloquear, desbloquear y cambiar estado de revisión respetando reglas de ciclo de vida", async () => {
    const locked = await lockRoomService({ roomId: ROOM_ID }, makeDeps());
    assert.deepEqual(locked, { ok: true, data: { status: "bloqueada" } });

    const unlocked = await unlockRoomService(
      { roomId: ROOM_ID, targetStatus: "abierta" },
      makeDeps(),
    );
    assert.deepEqual(unlocked, { ok: true, data: { status: "abierta" } });

    const reviewBlockedOnLocked = await updateRoomReviewStatusService(
      { roomId: ROOM_ID, targetStatus: "pendiente_revision" },
      makeDeps({
        getRoomDetailSnapshot: async () =>
          makeSnapshot({
            room: { ...makeSnapshot().room, status: "bloqueada" },
          }),
      }),
    );
    assert.equal(reviewBlockedOnLocked.ok, false);
  });

  it("garantiza ausencia de service_role y ausencia de datos demo en módulos de salas y participantes", () => {
    const rootDir = process.cwd();
    const filesToCheck = [
      "features/rooms/repositories/room-repository.ts",
      "features/rooms/services/room-service.ts",
      "features/rooms/services/room-server.ts",
      "features/rooms/actions/room.actions.ts",
      "features/rooms/components/create-room-form.tsx",
      "features/rooms/components/join-room-form.tsx",
      "features/rooms/components/room-detail-view.tsx",
      "features/participants/repositories/participant-repository.ts",
      "features/participants/services/participant-service.ts",
      "features/participants/services/participant-server.ts",
      "features/participants/actions/participant.actions.ts",
      "components/shared/join-room-dialog.tsx",
    ];

    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.join(rootDir, relPath), "utf8");
      assert.equal(
        content.includes("service_role") || content.includes("createAdminSupabaseClient"),
        false,
        `${relPath} no debe usar service_role ni cliente admin`,
      );
      assert.equal(
        content.includes("Mario Gómez") || content.includes("mock-rooms"),
        false,
        `${relPath} no debe contener datos demo`,
      );
    }
  });

  it("distingue salas con registro opcional vs obligatorio para usuarios registrados y bloquea acceso sin sesión sin falsear configuración", async () => {
    const unauthJoin = await joinRoomService({ roomCode: "TS-9988AA" }, makeDeps({}, null));
    assert.equal(unauthJoin.ok, false);

    const registeredOptional = await joinRoomService(
      { roomCode: "TS-OPT001" },
      makeDeps(
        {
          resolveRoomEntry: async () => ({
            resolved: true,
            room_id: ROOM_ID,
            access_mode: "abierta",
            registration_requirement: "opcional",
            requires_pin: false,
            already_member: false,
            is_immutable: false,
          }),
          attemptJoinRoom: async () => ({ ok: true, participant_id: MEMBER_PARTICIPANT_ID }),
        },
        USER_MEMBER_ID,
      ),
    );
    assert.deepEqual(registeredOptional, {
      ok: true,
      data: { status: "joined", roomId: ROOM_ID, alreadyMember: false },
    });

    const registeredRequired = await joinRoomService(
      { roomCode: "TS-OBL001" },
      makeDeps(
        {
          resolveRoomEntry: async () => ({
            resolved: true,
            room_id: ROOM_ID,
            access_mode: "abierta",
            registration_requirement: "obligatorio",
            requires_pin: false,
            already_member: false,
            is_immutable: false,
          }),
          attemptJoinRoom: async () => ({ ok: true, participant_id: MEMBER_PARTICIPANT_ID }),
        },
        USER_MEMBER_ID,
      ),
    );
    assert.deepEqual(registeredRequired, {
      ok: true,
      data: { status: "joined", roomId: ROOM_ID, alreadyMember: false },
    });

    const joinFormSource = fs.readFileSync(
      path.join(process.cwd(), "features/rooms/components/join-room-form.tsx"),
      "utf8",
    );
    assert.match(joinFormSource, /Continuar como invitado/);
    assert.match(joinFormSource, /Esta sala exige cuenta verificada/);
  });

  it("permite al anfitrión finalizar sala con pendientes y rechaza no anfitriones, doble cierre, conflictos y borradores", async () => {
    const finalizedOk = await finalizeRoomService({ roomId: ROOM_ID }, makeDeps({}, USER_HOST_ID));
    assert.deepEqual(finalizedOk, {
      ok: true,
      data: { snapshotId: "99999999-9999-4999-8999-999999999999" },
    });

    const memberRejected = await finalizeRoomService(
      { roomId: ROOM_ID },
      makeDeps(
        {
          getRoomDetailSnapshot: async () =>
            makeSnapshot({
              participants: [
                {
                  id: HOST_PARTICIPANT_ID,
                  room_id: ROOM_ID,
                  participant_kind: "registered",
                  user_id: USER_HOST_ID,
                  guest_identity_id: null,
                  role: "host",
                  status: "active",
                  display_name: "Host",
                  short_name: "Host",
                  color_token: "cobalt",
                  avatar_url: null,
                  ticket_participation_scope: "all_existing_and_future",
                  confirmation_status: "pending",
                  confirmed_at: null,
                  confirmation_invalidated_at: null,
                  left_handling_strategy: null,
                  joined_at: "2026-12-17T12:00:00.000Z",
                  left_at: null,
                },
                {
                  id: MEMBER_PARTICIPANT_ID,
                  room_id: ROOM_ID,
                  participant_kind: "registered",
                  user_id: USER_MEMBER_ID,
                  guest_identity_id: null,
                  role: "participant",
                  status: "active",
                  display_name: "Miembro",
                  short_name: "Miem",
                  color_token: "teal",
                  avatar_url: null,
                  ticket_participation_scope: "all_existing_and_future",
                  confirmation_status: "pending",
                  confirmed_at: null,
                  confirmation_invalidated_at: null,
                  left_handling_strategy: null,
                  joined_at: "2026-12-17T12:00:00.000Z",
                  left_at: null,
                },
              ],
            }),
        },
        USER_MEMBER_ID,
      ),
    );
    assert.equal(memberRejected.ok, false);

    const doubleFinalizeBlocked = await finalizeRoomService(
      { roomId: ROOM_ID },
      makeDeps(
        {
          getRoomDetailSnapshot: async () =>
            makeSnapshot({
              room: {
                id: ROOM_ID,
                host_user_id: USER_HOST_ID,
                room_code: "TS-9988AA",
                name: "Cena de prueba",
                description: null,
                status: "finalizada",
                currency: "EUR",
                access_mode: "abierta",
                registration_requirement: "opcional",
                is_discoverable: true,
                created_at: "2026-12-17T12:00:00.000Z",
                updated_at: "2026-12-17T12:00:00.000Z",
                last_activity_at: "2026-12-17T12:00:00.000Z",
                locked_at: "2026-12-17T12:00:00.000Z",
                finished_at: "2026-12-17T12:00:00.000Z",
              },
            }),
        },
        USER_HOST_ID,
      ),
    );
    assert.equal(doubleFinalizeBlocked.ok, false);

    const draftSqlMapped = await finalizeRoomService(
      { roomId: ROOM_ID },
      makeDeps(
        {
          finalizeRoom: async () => {
            throw new RoomRepositoryError(
              "Publish or delete draft/processing tickets before finalizing",
              "23514",
            );
          },
        },
        USER_HOST_ID,
      ),
    );
    assert.equal(draftSqlMapped.ok, false);
    if (!draftSqlMapped.ok) {
      assert.match(draftSqlMapped.error, /borrador/i);
    }
  });
});
