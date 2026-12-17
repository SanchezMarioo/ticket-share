import type { SupabaseClient } from "@supabase/supabase-js";
import {
  guestAdditionalConceptRpcListSchema,
  type UpsertAdditionalConceptInput,
} from "@/features/balances/schemas/concept-management.schema";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export interface AdditionalConceptRepository {
  listRoomAdditionalConcepts: (roomId: string) => Promise<RoomAdditionalConceptDetail[]>;
  upsertAdditionalConcept: (input: UpsertAdditionalConceptInput) => Promise<string>;
  deleteAdditionalConcept: (conceptId: string) => Promise<void>;
}

export function createSupabaseAdditionalConceptRepository(
  supabase: SupabaseClient<Database>,
): AdditionalConceptRepository {
  return {
    async listRoomAdditionalConcepts(roomId) {
      const [conceptsRes, allocationsRes] = await Promise.all([
        supabase
          .from("additional_concepts")
          .select("*")
          .eq("room_id", roomId)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true }),
        supabase
          .from("additional_concept_allocations")
          .select("additional_concept_id, participant_id, final_allocated_cents")
          .eq("room_id", roomId)
          .order("participant_id", { ascending: true }),
      ]);

      if (conceptsRes.error) {
        throw new RoomRepositoryError(conceptsRes.error.message, conceptsRes.error.code);
      }
      if (allocationsRes.error) {
        throw new RoomRepositoryError(allocationsRes.error.message, allocationsRes.error.code);
      }

      const allocationsMap = new Map<
        string,
        Array<{ participantId: string; amountCents: number }>
      >();
      for (const row of allocationsRes.data ?? []) {
        const list = allocationsMap.get(row.additional_concept_id) ?? [];
        list.push({
          participantId: row.participant_id,
          amountCents: row.final_allocated_cents,
        });
        allocationsMap.set(row.additional_concept_id, list);
      }

      return (conceptsRes.data ?? []).map((row) => ({
        id: row.id,
        roomId: row.room_id,
        ticketId: row.ticket_id,
        conceptType: row.concept_type,
        label: row.label,
        inputMode: row.input_mode,
        percentageValue: row.percentage_value !== null ? toNumber(row.percentage_value) : null,
        amountCents: row.amount_cents,
        distributionMethod: row.distribution_method,
        manualAllocations: allocationsMap.get(row.id) ?? [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    },

    async upsertAdditionalConcept(input) {
      const { data, error } = await supabase.rpc("upsert_additional_concept", {
        p_room_id: input.roomId,
        p_concept_id: input.conceptId ?? undefined,
        p_ticket_id: input.ticketId ?? undefined,
        p_concept_type: input.conceptType,
        p_label: input.label,
        p_input_mode: input.inputMode,
        p_percentage_value:
          input.inputMode === "percentage" && input.percentageValue != null
            ? input.percentageValue
            : undefined,
        p_amount_cents:
          input.inputMode === "fixed_amount" && input.amountCents != null
            ? input.amountCents
            : undefined,
        p_distribution_method: input.distributionMethod,
        p_manual_allocations: (input.distributionMethod === "manual"
          ? input.manualAllocations
          : []) as unknown as Json,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (typeof data !== "string") {
        throw new RoomRepositoryError(
          "Invalid concept identifier returned by upsert_additional_concept",
        );
      }

      return data;
    },

    async deleteAdditionalConcept(conceptId) {
      const { error } = await supabase.rpc("delete_additional_concept", {
        p_concept_id: conceptId,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },
  };
}

export function createGuestAdditionalConceptRepository() {
  return {
    async listGuestRoomAdditionalConcepts(
      sessionTokenHash: string,
      roomId: string,
    ): Promise<RoomAdditionalConceptDetail[]> {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("get_guest_room_additional_concepts", {
        p_session_token_hash: sessionTokenHash,
        p_room_id: roomId,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (data === null) {
        throw new RoomRepositoryError("Invalid or expired guest session");
      }

      const rows = guestAdditionalConceptRpcListSchema.parse(data);
      return rows.map((row) => ({
        id: row.id,
        roomId: row.room_id,
        ticketId: row.ticket_id,
        conceptType: row.concept_type,
        label: row.label,
        inputMode: row.input_mode,
        percentageValue: row.percentage_value !== null ? toNumber(row.percentage_value) : null,
        amountCents: row.amount_cents,
        distributionMethod: row.distribution_method,
        manualAllocations: row.manual_allocations.map((alloc) => ({
          participantId: alloc.participant_id,
          amountCents: alloc.amount_cents,
        })),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    },
  };
}
