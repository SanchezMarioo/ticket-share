import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateClosedRoomConflictResolution,
  evaluateHostTransfer,
  type RoomParticipantEntity,
} from "@/features/participants/types/participant-policy";
import { isRoomMutableStatus } from "@/features/rooms/types/room-domain";

function makeParticipant(overrides: Partial<RoomParticipantEntity> = {}): RoomParticipantEntity {
  return {
    id: "rp-1",
    roomId: "room-1",
    kind: "registered",
    userId: "user-1",
    role: "participant",
    status: "active",
    displayName: "Mario",
    shortName: "Mario",
    colorToken: "cobalt",
    ticketParticipationScope: "all_existing_and_future",
    confirmationStatus: "pending",
    ...overrides,
  };
}

describe("Políticas configurables de participantes y estado de sala", () => {
  it("evalúa correctamente la mutabilidad según Regla 15", () => {
    assert.equal(isRoomMutableStatus("abierta"), true);
    assert.equal(isRoomMutableStatus("pendiente_revision"), true);
    assert.equal(isRoomMutableStatus("bloqueada"), false);
    assert.equal(isRoomMutableStatus("finalizada"), false);
  });

  it("evalúa transferencia de anfitrión bajo política configurable sin fijar comportamiento único", () => {
    const host = makeParticipant({ id: "rp-host", role: "host", userId: "u-host" });
    const registeredTarget = makeParticipant({
      id: "rp-reg",
      role: "participant",
      kind: "registered",
      userId: "u-2",
    });
    const guestTarget = makeParticipant({
      id: "rp-guest",
      kind: "guest",
      userId: null,
      guestIdentityId: "g-1",
    });
    const managedTarget = makeParticipant({
      id: "rp-managed",
      kind: "managed",
      userId: null,
    });

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: host,
        targetParticipant: registeredTarget,
        policy: { mode: "disabled" },
      }).allowed,
      false,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: host,
        targetParticipant: registeredTarget,
        policy: { mode: "registered_active_only" },
      }).allowed,
      true,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "bloqueada",
        currentHost: host,
        targetParticipant: registeredTarget,
        policy: { mode: "registered_active_only" },
      }).allowed,
      true,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "finalizada",
        currentHost: host,
        targetParticipant: registeredTarget,
        policy: { mode: "registered_active_only" },
      }).allowed,
      false,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: host,
        targetParticipant: guestTarget,
        policy: { mode: "registered_active_only" },
      }).allowed,
      false,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: host,
        targetParticipant: managedTarget,
        policy: { mode: "registered_active_only" },
      }).allowed,
      false,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: host,
        targetParticipant: makeParticipant({ ...registeredTarget, roomId: "other-room" }),
        policy: { mode: "registered_active_only" },
      }).allowed,
      false,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: host,
        targetParticipant: makeParticipant({ ...registeredTarget, status: "left" }),
        policy: { mode: "registered_active_only" },
      }).allowed,
      false,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: makeParticipant({ ...host, role: "participant" }),
        targetParticipant: registeredTarget,
        policy: { mode: "registered_active_only" },
      }).allowed,
      false,
    );

    assert.equal(
      evaluateHostTransfer({
        roomStatus: "abierta",
        currentHost: host,
        targetParticipant: host,
        policy: { mode: "registered_active_only" },
      }).allowed,
      false,
    );
  });

  it("evalúa resolución de conflictos en salas bloqueadas y finalizadas de forma configurable", () => {
    const open = evaluateClosedRoomConflictResolution({
      roomStatus: "abierta",
      policy: { onLockedRoom: "deny", onFinalizedRoom: "deny" },
    });
    assert.deepEqual(open, { allowed: true, financialMutationAllowed: true });

    const lockedDenied = evaluateClosedRoomConflictResolution({
      roomStatus: "bloqueada",
      policy: { onLockedRoom: "deny", onFinalizedRoom: "deny" },
    });
    assert.equal(lockedDenied.allowed, false);

    const lockedAuditOnly = evaluateClosedRoomConflictResolution({
      roomStatus: "bloqueada",
      policy: { onLockedRoom: "identity_audit_only", onFinalizedRoom: "deny" },
    });
    assert.deepEqual(lockedAuditOnly, { allowed: true, financialMutationAllowed: false });

    const lockedRecalc = evaluateClosedRoomConflictResolution({
      roomStatus: "bloqueada",
      policy: { onLockedRoom: "allow_host_recalculation", onFinalizedRoom: "identity_audit_only" },
    });
    assert.deepEqual(lockedRecalc, { allowed: true, financialMutationAllowed: true });

    const finalizedDenied = evaluateClosedRoomConflictResolution({
      roomStatus: "finalizada",
      policy: { onLockedRoom: "allow_host_recalculation", onFinalizedRoom: "deny" },
    });
    assert.equal(finalizedDenied.allowed, false);

    const finalizedAudit = evaluateClosedRoomConflictResolution({
      roomStatus: "finalizada",
      policy: { onLockedRoom: "deny", onFinalizedRoom: "identity_audit_only" },
    });
    assert.deepEqual(finalizedAudit, { allowed: true, financialMutationAllowed: false });
  });
});
