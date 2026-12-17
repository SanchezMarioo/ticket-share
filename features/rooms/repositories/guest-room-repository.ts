import "server-only";

import {
  guestRoomBalanceSnapshotRpcSchema,
  type GuestRoomBalanceSnapshotRpcPayload,
} from "@/features/balances/schemas/snapshot.schema";
import type {
  ConfirmationStatus,
  LeftHandlingStrategy,
  TicketParticipationScope,
} from "@/features/participants/types/participant";
import type { ParticipantColorToken } from "@/features/profile/schemas/profile.schema";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import {
  guestRoomDetailRpcSchema,
  joinRoomAsGuestRpcResponseSchema,
  publicResolveRoomEntryRpcResponseSchema,
  type GuestRoomDetailRpcPayload,
  type JoinRoomAsGuestRpcResponse,
  type PublicResolveRoomEntryRpcResponse,
} from "@/features/rooms/schemas/room.schema";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createSupabaseClient } from "@/lib/supabase/client-factory";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

export interface GuestRoomRepository {
  resolveRoomEntryPublic: (params: {
    roomCode?: string | null;
    invitationToken?: string | null;
  }) => Promise<PublicResolveRoomEntryRpcResponse>;
  joinRoomAsGuest: (params: {
    roomCode?: string | null;
    invitationToken?: string | null;
    pinSecret?: string | null;
    displayName: string;
    shortName: string;
    avatarColor: ParticipantColorToken;
    ticketScope: TicketParticipationScope;
    newSessionTokenHash: string;
    sessionExpiresAt: string;
    existingSessionTokenHash?: string | null;
  }) => Promise<JoinRoomAsGuestRpcResponse>;
  getGuestRoomDetail: (
    sessionTokenHash: string,
    roomId: string,
  ) => Promise<GuestRoomDetailRpcPayload | null>;
  getGuestRoomBalanceSnapshot: (
    sessionTokenHash: string,
    roomId: string,
  ) => Promise<GuestRoomBalanceSnapshotRpcPayload | null>;
  updateGuestOwnConfirmation: (params: {
    sessionTokenHash: string;
    roomId: string;
    confirmationStatus: ConfirmationStatus;
  }) => Promise<boolean>;
  leaveRoomAsGuest: (params: {
    sessionTokenHash: string;
    roomId: string;
    strategy: LeftHandlingStrategy;
  }) => Promise<void>;
}

export function createGuestRoomRepository(): GuestRoomRepository {
  return {
    async resolveRoomEntryPublic(params) {
      const { url, publishableKey } = getSupabasePublicConfig();
      const anonClient = createSupabaseClient({
        url,
        publishableKey,
        accessToken: async () => null,
      });

      const { data, error } = await anonClient.rpc("resolve_room_entry_public", {
        p_room_code: params.roomCode ?? null,
        p_invitation_token: params.invitationToken ?? null,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return publicResolveRoomEntryRpcResponseSchema.parse(data);
    },

    async joinRoomAsGuest(params) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("join_room_as_guest", {
        p_room_code: params.roomCode ?? null,
        p_invitation_token: params.invitationToken ?? null,
        p_pin_secret: params.pinSecret ?? null,
        p_display_name: params.displayName,
        p_short_name: params.shortName,
        p_avatar_color: params.avatarColor,
        p_ticket_scope: params.ticketScope,
        p_new_session_token_hash: params.newSessionTokenHash,
        p_session_expires_at: params.sessionExpiresAt,
        p_existing_session_token_hash: params.existingSessionTokenHash ?? null,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return joinRoomAsGuestRpcResponseSchema.parse(data);
    },

    async getGuestRoomDetail(sessionTokenHash, roomId) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("get_guest_room_detail", {
        p_session_token_hash: sessionTokenHash,
        p_room_id: roomId,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (!data) {
        return null;
      }

      return guestRoomDetailRpcSchema.parse(data);
    },

    async getGuestRoomBalanceSnapshot(sessionTokenHash, roomId) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("get_guest_room_balance_snapshot", {
        p_session_token_hash: sessionTokenHash,
        p_room_id: roomId,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (!data) {
        return null;
      }

      return guestRoomBalanceSnapshotRpcSchema.parse(data);
    },

    async updateGuestOwnConfirmation({ sessionTokenHash, roomId, confirmationStatus }) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("update_guest_own_confirmation", {
        p_session_token_hash: sessionTokenHash,
        p_room_id: roomId,
        p_confirmation_status: confirmationStatus,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return Boolean(data);
    },

    async leaveRoomAsGuest({ sessionTokenHash, roomId, strategy }) {
      const admin = createAdminSupabaseClient();
      const { error } = await admin.rpc("leave_room_as_guest", {
        p_session_token_hash: sessionTokenHash,
        p_room_id: roomId,
        p_strategy: strategy,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },
  };
}
