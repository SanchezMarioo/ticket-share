import type {
  AddManagedParticipantInput,
  RemoveOrLeaveParticipantInput,
  UpdateManagedParticipantInput,
} from "@/features/participants/schemas/participant.schema";
import type { ConfirmationStatus } from "@/features/participants/types/participant";
import {
  roomParticipantDetailRowSchema,
  type RoomParticipantDetailRow,
} from "@/features/rooms/schemas/room.schema";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

type SupabaseServerClient = ReturnType<typeof createServerSupabaseClient>;

export class ParticipantRepositoryError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "ParticipantRepositoryError";
    this.code = code;
  }
}

export interface RoomParticipantContextRow {
  roomStatus: "abierta" | "pendiente_revision" | "bloqueada" | "finalizada";
  participants: RoomParticipantDetailRow[];
}

export interface ParticipantRepository {
  getRoomParticipantsContext: (roomId: string) => Promise<RoomParticipantContextRow | null>;
  insertManagedParticipant: (
    input: AddManagedParticipantInput,
  ) => Promise<RoomParticipantDetailRow>;
  updateManagedParticipant: (
    input: UpdateManagedParticipantInput,
  ) => Promise<RoomParticipantDetailRow | null>;
  updateOwnConfirmation: (params: {
    roomId: string;
    participantId: string;
    confirmationStatus: ConfirmationStatus;
  }) => Promise<boolean>;
  updateManagedConfirmation: (params: {
    roomId: string;
    participantId: string;
    confirmationStatus: ConfirmationStatus;
  }) => Promise<boolean>;
  removeOrLeaveParticipant: (input: RemoveOrLeaveParticipantInput) => Promise<void>;
  transferRoomHost: (roomId: string, targetParticipantId: string) => Promise<void>;
}

export function createSupabaseParticipantRepository(
  supabase: SupabaseServerClient,
): ParticipantRepository {
  return {
    async getRoomParticipantsContext(roomId) {
      const [roomRes, partsRes] = await Promise.all([
        supabase.from("rooms").select("status").eq("id", roomId).maybeSingle(),
        supabase
          .from("room_participants")
          .select(
            "id, room_id, participant_kind, user_id, guest_identity_id, role, status, display_name, short_name, color_token, avatar_url, ticket_participation_scope, confirmation_status, confirmed_at, confirmation_invalidated_at, left_handling_strategy, joined_at, left_at",
          )
          .eq("room_id", roomId)
          .order("joined_at", { ascending: true }),
      ]);

      if (roomRes.error) {
        throw new ParticipantRepositoryError(roomRes.error.message, roomRes.error.code);
      }
      if (partsRes.error) {
        throw new ParticipantRepositoryError(partsRes.error.message, partsRes.error.code);
      }

      if (!roomRes.data || typeof roomRes.data.status !== "string") {
        return null;
      }

      return {
        roomStatus: roomRes.data.status as RoomParticipantContextRow["roomStatus"],
        participants: (partsRes.data ?? []).map((entry) =>
          roomParticipantDetailRowSchema.parse(entry),
        ),
      };
    },

    async insertManagedParticipant(input) {
      const { data, error } = await supabase
        .from("room_participants")
        .insert({
          room_id: input.roomId,
          participant_kind: "managed",
          role: "participant",
          status: "active",
          display_name: input.displayName,
          short_name: input.shortName,
          color_token: input.colorToken,
          ticket_participation_scope: input.ticketParticipationScope,
        })
        .select(
          "id, room_id, participant_kind, user_id, guest_identity_id, role, status, display_name, short_name, color_token, avatar_url, ticket_participation_scope, confirmation_status, confirmed_at, confirmation_invalidated_at, left_handling_strategy, joined_at, left_at",
        )
        .single();

      if (error || !data) {
        throw new ParticipantRepositoryError(
          error?.message ?? "No se pudo añadir el participante administrado.",
          error?.code,
        );
      }

      return roomParticipantDetailRowSchema.parse(data);
    },

    async updateManagedParticipant(input) {
      const { data, error } = await supabase
        .from("room_participants")
        .update({
          display_name: input.displayName,
          short_name: input.shortName,
          color_token: input.colorToken,
        })
        .eq("id", input.participantId)
        .eq("room_id", input.roomId)
        .eq("participant_kind", "managed")
        .select(
          "id, room_id, participant_kind, user_id, guest_identity_id, role, status, display_name, short_name, color_token, avatar_url, ticket_participation_scope, confirmation_status, confirmed_at, confirmation_invalidated_at, left_handling_strategy, joined_at, left_at",
        )
        .maybeSingle();

      if (error) {
        throw new ParticipantRepositoryError(error.message, error.code);
      }

      return data ? roomParticipantDetailRowSchema.parse(data) : null;
    },

    async updateOwnConfirmation({ roomId, confirmationStatus }) {
      const { data, error } = await supabase.rpc("update_own_confirmation", {
        p_room_id: roomId,
        p_confirmation_status: confirmationStatus,
      });

      if (error) {
        throw new ParticipantRepositoryError(error.message, error.code);
      }

      return Boolean(data);
    },

    async updateManagedConfirmation({ roomId, participantId, confirmationStatus }) {
      const { data, error } = await supabase.rpc("update_managed_participant_confirmation", {
        p_room_id: roomId,
        p_participant_id: participantId,
        p_confirmation_status: confirmationStatus,
      });

      if (error) {
        throw new ParticipantRepositoryError(error.message, error.code);
      }

      return Boolean(data);
    },

    async removeOrLeaveParticipant(input) {
      const { error } = await supabase.rpc("remove_or_leave_participant", {
        p_room_id: input.roomId,
        p_participant_id: input.participantId,
        p_target_status: input.targetStatus,
        p_strategy: input.strategy,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },

    async transferRoomHost(roomId, targetParticipantId) {
      const { error } = await supabase.rpc("transfer_room_host", {
        p_room_id: roomId,
        p_target_participant_id: targetParticipantId,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },
  };
}
