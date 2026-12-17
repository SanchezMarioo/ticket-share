import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ParticipantRepository,
  RoomParticipantContextRow,
} from "@/features/participants/repositories/participant-repository";
import {
  addManagedParticipantService,
  removeOrLeaveParticipantService,
  transferRoomHostService,
  updateManagedConfirmationService,
  updateManagedParticipantService,
  updateOwnConfirmationService,
  type ParticipantServiceDeps,
} from "@/features/participants/services/participant-service";
import type { RoomParticipantDetailRow } from "@/features/rooms/schemas/room.schema";
import type { RoomStatus } from "@/features/rooms/types/room-domain";

const HOST_USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const ROOM_ID = "33333333-3333-4333-8333-333333333333";
const HOST_RP_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_RP_ID = "55555555-5555-4555-8555-555555555555";
const MANAGED_RP_ID = "66666666-6666-4666-8666-666666666666";

function makeParticipantRow(
  overrides: Partial<RoomParticipantDetailRow> = {},
): RoomParticipantDetailRow {
  const now = "2026-12-17T12:00:00.000Z";
  return {
    id: HOST_RP_ID,
    room_id: ROOM_ID,
    participant_kind: "registered",
    user_id: HOST_USER_ID,
    guest_identity_id: null,
    role: "host",
    status: "active",
    display_name: "Anfitrión",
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
    ...overrides,
  };
}

function makeContext(
  roomStatus: RoomStatus = "abierta",
  extraParticipants: RoomParticipantDetailRow[] = [],
): RoomParticipantContextRow {
  return {
    roomStatus,
    participants: [
      makeParticipantRow(),
      makeParticipantRow({
        id: OTHER_RP_ID,
        user_id: OTHER_USER_ID,
        role: "participant",
        display_name: "Lucía",
        short_name: "Lucía",
        color_token: "teal",
      }),
      makeParticipantRow({
        id: MANAGED_RP_ID,
        participant_kind: "managed",
        user_id: null,
        role: "participant",
        display_name: "Invitado Sin Móvil",
        short_name: "SinMov",
        color_token: "ochre",
      }),
      ...extraParticipants,
    ],
  };
}

function makeDeps(
  roomStatus: RoomStatus = "abierta",
  repoOverrides: Partial<ParticipantRepository> = {},
  internalUserId: string | null = HOST_USER_ID,
): ParticipantServiceDeps {
  const context = makeContext(roomStatus);
  const defaultRepo: ParticipantRepository = {
    getRoomParticipantsContext: async () => context,
    insertManagedParticipant: async (input) =>
      makeParticipantRow({
        id: MANAGED_RP_ID,
        participant_kind: "managed",
        user_id: null,
        role: "participant",
        display_name: input.displayName,
        short_name: input.shortName,
        color_token: input.colorToken,
        ticket_participation_scope: input.ticketParticipationScope,
      }),
    updateManagedParticipant: async (input) =>
      makeParticipantRow({
        id: input.participantId,
        participant_kind: "managed",
        user_id: null,
        role: "participant",
        display_name: input.displayName,
        short_name: input.shortName,
        color_token: input.colorToken,
      }),
    updateOwnConfirmation: async () => true,
    updateManagedConfirmation: async () => true,
    removeOrLeaveParticipant: async () => {},
    transferRoomHost: async () => {},
  };

  return {
    getContext: async () => (internalUserId ? { internalUserId } : null),
    repo: { ...defaultRepo, ...repoOverrides },
  };
}

describe("participant-service", () => {
  it("permite al anfitrión añadir y editar participantes administrados solo en salas mutables", async () => {
    const added = await addManagedParticipantService(
      {
        roomId: ROOM_ID,
        displayName: "Ana Sin Cuenta",
        shortName: "Ana",
        colorToken: "plum",
        ticketParticipationScope: "future_only",
      },
      makeDeps("abierta"),
    );
    assert.equal(added.ok, true);
    if (added.ok) {
      assert.equal(added.data.participantKind, "managed");
      assert.equal(added.data.ticketParticipationScope, "future_only");
    }

    const blockedLocked = await addManagedParticipantService(
      {
        roomId: ROOM_ID,
        displayName: "Ana",
        shortName: "Ana",
        colorToken: "plum",
      },
      makeDeps("bloqueada"),
    );
    assert.equal(blockedLocked.ok, false);

    const nonHostAttempt = await updateManagedParticipantService(
      {
        roomId: ROOM_ID,
        participantId: MANAGED_RP_ID,
        displayName: "Otro",
        shortName: "Otro",
        colorToken: "olive",
      },
      makeDeps("abierta", {}, OTHER_USER_ID),
    );
    assert.equal(nonHostAttempt.ok, false);

    const cannotEditRegistered = await updateManagedParticipantService(
      {
        roomId: ROOM_ID,
        participantId: OTHER_RP_ID,
        displayName: "No Permitido",
        shortName: "No",
        colorToken: "rose",
      },
      makeDeps("abierta"),
    );
    assert.equal(cannotEditRegistered.ok, false);
  });

  it("permite confirmar consumos usando exclusivamente la identidad del participante actual", async () => {
    let updatedParticipantId = "";
    const result = await updateOwnConfirmationService(
      { roomId: ROOM_ID, confirmationStatus: "confirmed" },
      makeDeps(
        "pendiente_revision",
        {
          updateOwnConfirmation: async (input) => {
            updatedParticipantId = input.participantId;
            return true;
          },
        },
        OTHER_USER_ID,
      ),
    );

    assert.deepEqual(result, { ok: true, data: { confirmationStatus: "confirmed" } });
    assert.equal(updatedParticipantId, OTHER_RP_ID);

    const lockedResult = await updateOwnConfirmationService(
      { roomId: ROOM_ID, confirmationStatus: "confirmed" },
      makeDeps("finalizada", {}, OTHER_USER_ID),
    );
    assert.equal(lockedResult.ok, false);
  });

  it("gestiona salida voluntaria y expulsión y bloquea salida directa del anfitrión", async () => {
    const selfLeave = await removeOrLeaveParticipantService(
      {
        roomId: ROOM_ID,
        participantId: OTHER_RP_ID,
        targetStatus: "left",
        strategy: "release_consumptions",
      },
      makeDeps("abierta", {}, OTHER_USER_ID),
    );
    assert.deepEqual(selfLeave, {
      ok: true,
      data: { targetStatus: "left", selfLeft: true },
    });

    const hostExpulsion = await removeOrLeaveParticipantService(
      {
        roomId: ROOM_ID,
        participantId: OTHER_RP_ID,
        targetStatus: "removed",
        strategy: "keep_consumptions",
      },
      makeDeps("abierta", {}, HOST_USER_ID),
    );
    assert.deepEqual(hostExpulsion, {
      ok: true,
      data: { targetStatus: "removed", selfLeft: false },
    });

    const memberExpelBlocked = await removeOrLeaveParticipantService(
      {
        roomId: ROOM_ID,
        participantId: MANAGED_RP_ID,
        targetStatus: "removed",
        strategy: "release_consumptions",
      },
      makeDeps("abierta", {}, OTHER_USER_ID),
    );
    assert.equal(memberExpelBlocked.ok, false);

    const hostSelfLeaveBlocked = await removeOrLeaveParticipantService(
      {
        roomId: ROOM_ID,
        participantId: HOST_RP_ID,
        targetStatus: "left",
        strategy: "keep_consumptions",
      },
      makeDeps("abierta", {}, HOST_USER_ID),
    );
    assert.equal(hostSelfLeaveBlocked.ok, false);
  });

  it("permite transferir anfitrión en abierta, pendiente_revision y bloqueada y lo prohíbe en finalizada y hacia managed", async () => {
    for (const allowedStatus of ["abierta", "pendiente_revision", "bloqueada"] as const) {
      const transferred = await transferRoomHostService(
        { roomId: ROOM_ID, targetParticipantId: OTHER_RP_ID },
        makeDeps(allowedStatus, {}, HOST_USER_ID),
      );
      assert.deepEqual(transferred, {
        ok: true,
        data: { newHostParticipantId: OTHER_RP_ID },
      });
    }

    const blockedOnFinalized = await transferRoomHostService(
      { roomId: ROOM_ID, targetParticipantId: OTHER_RP_ID },
      makeDeps("finalizada", {}, HOST_USER_ID),
    );
    assert.equal(blockedOnFinalized.ok, false);

    const blockedOnManaged = await transferRoomHostService(
      { roomId: ROOM_ID, targetParticipantId: MANAGED_RP_ID },
      makeDeps("abierta", {}, HOST_USER_ID),
    );
    assert.equal(blockedOnManaged.ok, false);
  });

  it("permite al anfitrión confirmar a participantes managed activos y rechaza no anfitriones o salas inmutables", async () => {
    const okHost = await updateManagedConfirmationService(
      { roomId: ROOM_ID, participantId: MANAGED_RP_ID, confirmationStatus: "confirmed" },
      makeDeps("abierta", {}, HOST_USER_ID),
    );
    assert.deepEqual(okHost, {
      ok: true,
      data: { participantId: MANAGED_RP_ID, confirmationStatus: "confirmed" },
    });

    const nonHostRejected = await updateManagedConfirmationService(
      { roomId: ROOM_ID, participantId: MANAGED_RP_ID, confirmationStatus: "confirmed" },
      makeDeps("abierta", {}, OTHER_USER_ID),
    );
    assert.equal(nonHostRejected.ok, false);

    const registeredTargetRejected = await updateManagedConfirmationService(
      { roomId: ROOM_ID, participantId: OTHER_RP_ID, confirmationStatus: "confirmed" },
      makeDeps("abierta", {}, HOST_USER_ID),
    );
    assert.equal(registeredTargetRejected.ok, false);

    const finalizedRejected = await updateManagedConfirmationService(
      { roomId: ROOM_ID, participantId: MANAGED_RP_ID, confirmationStatus: "confirmed" },
      makeDeps("finalizada", {}, HOST_USER_ID),
    );
    assert.equal(finalizedRejected.ok, false);
  });
});
