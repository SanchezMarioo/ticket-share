import { z } from "zod";
import {
  attemptJoinRoomRpcResponseSchema,
  resolveRoomEntryRpcResponseSchema,
  roomDetailRowSchema,
  roomEventDetailRowSchema,
  roomInvitationRowSchema,
  roomParticipantDetailRowSchema,
  type AttemptJoinRoomRpcResponse,
  type CreateRoomInput,
  type ResolveRoomEntryRpcResponse,
  type RoomDetailRow,
  type RoomEventDetailRow,
  type RoomInvitationRow,
  type RoomParticipantDetailRow,
} from "@/features/rooms/schemas/room.schema";
import type { TicketParticipationScope } from "@/features/participants/types/participant";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

type SupabaseServerClient = ReturnType<typeof createServerSupabaseClient>;

export class RoomRepositoryError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "RoomRepositoryError";
    this.code = code;
  }
}

export interface RoomRawDetailSnapshot {
  room: RoomDetailRow;
  participants: RoomParticipantDetailRow[];
  invitations: RoomInvitationRow[];
  events: RoomEventDetailRow[];
  pendingIdentityConflictsCount: number;
}

export interface RoomRepository {
  createRoom: (input: CreateRoomInput) => Promise<string>;
  resolveRoomEntry: (params: {
    roomCode?: string | null;
    invitationToken?: string | null;
  }) => Promise<ResolveRoomEntryRpcResponse>;
  attemptJoinRoom: (params: {
    roomId: string;
    pinSecret?: string | null;
    invitationToken?: string | null;
    ticketScope: TicketParticipationScope;
  }) => Promise<AttemptJoinRoomRpcResponse>;
  getRoomDetailSnapshot: (
    roomId: string,
    internalUserId: string,
  ) => Promise<RoomRawDetailSnapshot | null>;
  createInvitation: (params: {
    roomId: string;
    createdByParticipantId: string;
    tokenHash: string;
    maxUses: number | null;
    expiresAt: string | null;
  }) => Promise<RoomInvitationRow>;
  revokeInvitation: (roomId: string, invitationId: string) => Promise<boolean>;
  lockRoom: (roomId: string) => Promise<void>;
  unlockRoom: (roomId: string, targetStatus: "abierta" | "pendiente_revision") => Promise<void>;
  updateRoomReviewStatus: (
    roomId: string,
    targetStatus: "abierta" | "pendiente_revision",
  ) => Promise<void>;
  finalizeRoom: (roomId: string) => Promise<string>;
}

const uuidSchema = z.string().uuid();

export function createSupabaseRoomRepository(supabase: SupabaseServerClient): RoomRepository {
  return {
    async createRoom(input) {
      const { data, error } = await supabase.rpc("create_room", {
        p_name: input.name,
        p_description: input.description,
        p_currency: input.currency,
        p_access_mode: input.accessMode,
        p_registration_requirement: input.registrationRequirement,
        p_is_discoverable: input.accessMode === "solo_invitacion" ? false : input.isDiscoverable,
        p_room_code: null,
        p_pin_secret: input.accessMode === "por_codigo" ? input.pinSecret : null,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return uuidSchema.parse(data);
    },

    async resolveRoomEntry(params) {
      const { data, error } = await supabase.rpc("resolve_room_entry", {
        p_room_code: params.roomCode ?? null,
        p_invitation_token: params.invitationToken ?? null,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return resolveRoomEntryRpcResponseSchema.parse(data);
    },

    async attemptJoinRoom(params) {
      const { data, error } = await supabase.rpc("attempt_join_room", {
        p_room_id: params.roomId,
        p_pin_secret: params.pinSecret ?? null,
        p_invitation_token: params.invitationToken ?? null,
        p_ticket_scope: params.ticketScope,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return attemptJoinRoomRpcResponseSchema.parse(data);
    },

    async getRoomDetailSnapshot(roomId, internalUserId) {
      const roomRes = await supabase
        .from("rooms")
        .select(
          "id, host_user_id, room_code, name, description, status, currency, access_mode, registration_requirement, is_discoverable, created_at, updated_at, last_activity_at, locked_at, finished_at",
        )
        .eq("id", roomId)
        .maybeSingle();

      if (roomRes.error) {
        throw new RoomRepositoryError(roomRes.error.message, roomRes.error.code);
      }

      if (!roomRes.data) {
        return null;
      }

      const room = roomDetailRowSchema.parse(roomRes.data);
      const isHostCandidate = room.host_user_id === internalUserId;

      const [participantsRes, eventsRes, conflictsRes, invitationsRes] = await Promise.all([
        supabase
          .from("room_participants")
          .select(
            "id, room_id, participant_kind, user_id, guest_identity_id, role, status, display_name, short_name, color_token, avatar_url, ticket_participation_scope, confirmation_status, confirmed_at, confirmation_invalidated_at, left_handling_strategy, joined_at, left_at",
          )
          .eq("room_id", roomId)
          .order("joined_at", { ascending: true }),
        supabase
          .from("room_events")
          .select(
            "id, room_id, actor_participant_id, actor_type, event_type, entity_type, entity_id, payload, created_at",
          )
          .eq("room_id", roomId)
          .order("created_at", { ascending: false })
          .limit(20),
        supabase
          .from("room_identity_conflicts")
          .select("id", { count: "exact", head: true })
          .eq("room_id", roomId)
          .eq("status", "pending_host_review"),
        isHostCandidate
          ? supabase
              .from("room_invitations")
              .select(
                "id, room_id, created_by_participant_id, max_uses, uses_count, expires_at, revoked_at, created_at",
              )
              .eq("room_id", roomId)
              .order("created_at", { ascending: false })
              .limit(30)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (participantsRes.error) {
        throw new RoomRepositoryError(participantsRes.error.message, participantsRes.error.code);
      }
      if (eventsRes.error) {
        throw new RoomRepositoryError(eventsRes.error.message, eventsRes.error.code);
      }
      if (conflictsRes.error) {
        throw new RoomRepositoryError(conflictsRes.error.message, conflictsRes.error.code);
      }
      if (invitationsRes.error) {
        throw new RoomRepositoryError(invitationsRes.error.message, invitationsRes.error.code);
      }

      return {
        room,
        participants: (participantsRes.data ?? []).map((entry) =>
          roomParticipantDetailRowSchema.parse(entry),
        ),
        invitations: (invitationsRes.data ?? []).map((entry) =>
          roomInvitationRowSchema.parse(entry),
        ),
        events: (eventsRes.data ?? []).map((entry) => roomEventDetailRowSchema.parse(entry)),
        pendingIdentityConflictsCount: conflictsRes.count ?? 0,
      };
    },

    async createInvitation(params) {
      const { data, error } = await supabase
        .from("room_invitations")
        .insert({
          room_id: params.roomId,
          created_by_participant_id: params.createdByParticipantId,
          token_hash: params.tokenHash,
          max_uses: params.maxUses,
          expires_at: params.expiresAt,
        })
        .select(
          "id, room_id, created_by_participant_id, max_uses, uses_count, expires_at, revoked_at, created_at",
        )
        .single();

      if (error || !data) {
        throw new RoomRepositoryError(
          error?.message ?? "No se pudo crear la invitación.",
          error?.code,
        );
      }

      return roomInvitationRowSchema.parse(data);
    },

    async revokeInvitation(roomId, invitationId) {
      const { data, error } = await supabase
        .from("room_invitations")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", invitationId)
        .eq("room_id", roomId)
        .is("revoked_at", null)
        .select("id")
        .maybeSingle();

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return Boolean(data);
    },

    async lockRoom(roomId) {
      const { error } = await supabase.rpc("lock_room", { p_room_id: roomId });
      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },

    async unlockRoom(roomId, targetStatus) {
      const { error } = await supabase.rpc("unlock_room", {
        p_room_id: roomId,
        p_target_status: targetStatus,
      });
      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },

    async updateRoomReviewStatus(roomId, targetStatus) {
      const { error } = await supabase
        .from("rooms")
        .update({
          status: targetStatus,
          last_activity_at: new Date().toISOString(),
        })
        .eq("id", roomId)
        .in("status", ["abierta", "pendiente_revision"]);

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },

    async finalizeRoom(roomId) {
      const { data, error } = await supabase.rpc("finalize_room", {
        p_room_id: roomId,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return uuidSchema.parse(data);
    },
  };
}
