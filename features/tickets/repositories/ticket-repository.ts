import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import {
  deleteTicketRpcResponseSchema,
  guestTicketRpcListSchema,
  saveTicketReviewRpcResponseSchema,
  type CreateTicketInput,
  type GuestTicketRpcRow,
  type SaveTicketReviewInput,
} from "@/features/tickets/schemas/ticket.schema";
import { buildTicketItemAllocationSummary } from "@/features/tickets/services/ticket-allocation-summary";
import type {
  DeleteTicketResult,
  OcrStatus,
  SaveTicketReviewResult,
  TicketAdditionalConceptSummary,
  TicketDetailSummary,
  TicketItemConsumptionSummary,
  TicketOcrExtractionSummary,
  TicketRevisionSummary,
  TicketStatus,
} from "@/features/tickets/types/ticket-domain";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";

const TICKET_PHOTOS_BUCKET = "ticket-photos";
const SIGNED_URL_TTL_SECONDS = 300;

export interface TicketRepository {
  listRoomTickets: (roomId: string, isHost: boolean) => Promise<TicketDetailSummary[]>;
  getTicketSummary: (
    roomId: string,
    ticketId: string,
    isHost: boolean,
  ) => Promise<TicketDetailSummary | null>;
  createTicket: (input: CreateTicketInput) => Promise<string>;
  uploadAndAttachPhoto: (params: {
    roomId: string;
    ticketId: string;
    storagePath: string;
    bytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  }) => Promise<void>;
  getSignedPhotoUrl: (roomId: string, ticketId: string, isHost: boolean) => Promise<string | null>;
  saveTicketReviewAndItems: (input: SaveTicketReviewInput) => Promise<SaveTicketReviewResult>;
  setTicketStatus: (ticketId: string, targetStatus: "active" | "ready" | "locked") => Promise<void>;
  deleteTicketSafely: (
    ticketId: string,
    confirmWithConsumptions: boolean,
  ) => Promise<DeleteTicketResult>;
  upsertItemConsumption: (params: {
    ticketItemId: string;
    participantId: string;
    quantity: number;
  }) => Promise<string | null>;
}

function toNumber(value: number | string | null | undefined, fallback = 0): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function mapOcrExtractionRow(
  row: Database["public"]["Tables"]["ticket_ocr_extractions"]["Row"],
): TicketOcrExtractionSummary {
  const aiPayload =
    typeof row.ai_structured_payload === "object" &&
    row.ai_structured_payload !== null &&
    !Array.isArray(row.ai_structured_payload)
      ? (row.ai_structured_payload as Record<string, unknown>)
      : null;

  const warningsRaw = aiPayload?.warnings;
  const warnings = Array.isArray(warningsRaw)
    ? warningsRaw.filter((entry): entry is string => typeof entry === "string")
    : [];

  const detectedCurrency =
    typeof aiPayload?.detectedCurrency === "string" ? aiPayload.detectedCurrency : null;
  const declaredTotalCents =
    typeof aiPayload?.declaredTotalCents === "number" &&
    Number.isSafeInteger(aiPayload.declaredTotalCents)
      ? aiPayload.declaredTotalCents
      : null;
  const pricesIncludeVat =
    typeof aiPayload?.pricesIncludeVat === "boolean" ? aiPayload.pricesIncludeVat : null;
  const vatPercentage =
    typeof aiPayload?.vatPercentage === "number" && Number.isFinite(aiPayload.vatPercentage)
      ? aiPayload.vatPercentage
      : null;
  const subtotalDeltaCents =
    typeof aiPayload?.subtotalDeltaCents === "number" &&
    Number.isSafeInteger(aiPayload.subtotalDeltaCents)
      ? aiPayload.subtotalDeltaCents
      : null;
  const extractedItemsCount = Array.isArray(aiPayload?.items) ? aiPayload.items.length : 0;

  const ocrPayload =
    typeof row.ocr_raw_payload === "object" &&
    row.ocr_raw_payload !== null &&
    !Array.isArray(row.ocr_raw_payload)
      ? (row.ocr_raw_payload as Record<string, unknown>)
      : null;
  const rawTextPreview =
    typeof ocrPayload?.rawText === "string" ? ocrPayload.rawText.slice(0, 600) : null;
  const extractionId =
    typeof ocrPayload?.extractionId === "string" ? ocrPayload.extractionId : null;
  const purpose = typeof ocrPayload?.purpose === "string" ? ocrPayload.purpose : null;
  const pageCount =
    typeof ocrPayload?.pageCount === "number" && Number.isSafeInteger(ocrPayload.pageCount)
      ? ocrPayload.pageCount
      : null;
  const isIncomplete = ocrPayload?.isIncomplete === true;

  return {
    id: row.id,
    ocrProvider: row.ocr_provider,
    extractionId,
    purpose,
    pageCount,
    isIncomplete,
    aiModel: row.ai_model,
    confidenceScore: row.confidence_score !== null ? toNumber(row.confidence_score, 0) : null,
    status: row.status,
    errorMessage: row.error_message,
    warnings,
    detectedCurrency,
    declaredTotalCents,
    pricesIncludeVat,
    vatPercentage,
    subtotalDeltaCents,
    extractedItemsCount,
    rawTextPreview,
    createdAt: row.created_at,
  };
}

export function createSupabaseTicketRepository(
  supabase: SupabaseClient<Database>,
): TicketRepository {
  async function generateSignedUrl(storagePath: string | null): Promise<string | null> {
    if (!storagePath) {
      return null;
    }
    const { data, error } = await supabase.storage
      .from(TICKET_PHOTOS_BUCKET)
      .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      return null;
    }
    return data.signedUrl;
  }

  return {
    async listRoomTickets(roomId, isHost) {
      const ticketsRes = await supabase
        .from("tickets")
        .select("*")
        .eq("room_id", roomId)
        .order("created_at", { ascending: false });

      if (ticketsRes.error) {
        throw new RoomRepositoryError(ticketsRes.error.message, ticketsRes.error.code);
      }

      const ticketRows = ticketsRes.data ?? [];
      if (ticketRows.length === 0) {
        return [];
      }

      const ticketIds = ticketRows.map((t) => t.id);

      const [
        itemsRes,
        consumptionsRes,
        tpRes,
        activeRpRes,
        conceptsRes,
        conceptAllocsRes,
        revisionsRes,
        ocrRes,
      ] = await Promise.all([
        supabase
          .from("ticket_items")
          .select("*")
          .in("ticket_id", ticketIds)
          .order("display_order", { ascending: true })
          .order("id", { ascending: true }),
        supabase
          .from("item_consumptions")
          .select("*")
          .in("ticket_id", ticketIds)
          .order("created_at", { ascending: true }),
        supabase
          .from("ticket_participants")
          .select("ticket_id, participant_id, is_eligible")
          .in("ticket_id", ticketIds)
          .eq("is_eligible", true),
        supabase
          .from("room_participants")
          .select("id")
          .eq("room_id", roomId)
          .eq("status", "active"),
        supabase
          .from("additional_concepts")
          .select("*")
          .in("ticket_id", ticketIds)
          .order("created_at", { ascending: true }),
        supabase
          .from("additional_concept_allocations")
          .select("additional_concept_id, participant_id, final_allocated_cents")
          .eq("room_id", roomId),
        supabase
          .from("ticket_revisions")
          .select("id, ticket_id, edited_by_participant_id, change_summary, created_at")
          .in("ticket_id", ticketIds)
          .order("created_at", { ascending: false }),
        isHost
          ? supabase
              .from("ticket_ocr_extractions")
              .select("*")
              .in("ticket_id", ticketIds)
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (itemsRes.error) {
        throw new RoomRepositoryError(itemsRes.error.message, itemsRes.error.code);
      }
      if (consumptionsRes.error) {
        throw new RoomRepositoryError(consumptionsRes.error.message, consumptionsRes.error.code);
      }
      if (tpRes.error) {
        throw new RoomRepositoryError(tpRes.error.message, tpRes.error.code);
      }
      if (activeRpRes.error) {
        throw new RoomRepositoryError(activeRpRes.error.message, activeRpRes.error.code);
      }
      if (conceptsRes.error) {
        throw new RoomRepositoryError(conceptsRes.error.message, conceptsRes.error.code);
      }
      if (conceptAllocsRes.error) {
        throw new RoomRepositoryError(conceptAllocsRes.error.message, conceptAllocsRes.error.code);
      }
      if (revisionsRes.error) {
        throw new RoomRepositoryError(revisionsRes.error.message, revisionsRes.error.code);
      }
      if (ocrRes.error) {
        throw new RoomRepositoryError(ocrRes.error.message, ocrRes.error.code);
      }

      const activeParticipantIds = new Set((activeRpRes.data ?? []).map((rp) => rp.id));
      const allocationsByConceptId = new Map<
        string,
        Array<{ participantId: string; amountCents: number }>
      >();
      for (const alloc of conceptAllocsRes.data ?? []) {
        const list = allocationsByConceptId.get(alloc.additional_concept_id) ?? [];
        list.push({
          participantId: alloc.participant_id,
          amountCents: alloc.final_allocated_cents,
        });
        allocationsByConceptId.set(alloc.additional_concept_id, list);
      }

      const signedUrls = await Promise.all(
        ticketRows.map((ticket) =>
          ticket.photo_storage_path && !ticket.photo_deleted_at
            ? generateSignedUrl(ticket.photo_storage_path)
            : Promise.resolve(null),
        ),
      );

      return ticketRows.map((ticket, index): TicketDetailSummary => {
        const eligibleIds = (tpRes.data ?? [])
          .filter(
            (row) => row.ticket_id === ticket.id && activeParticipantIds.has(row.participant_id),
          )
          .map((row) => row.participant_id);

        const rawTicketConsumptions = (consumptionsRes.data ?? []).filter(
          (row) => row.ticket_id === ticket.id,
        );

        const rawItems = (itemsRes.data ?? []).filter((item) => item.ticket_id === ticket.id);
        const items = rawItems.map((item) => {
          const itemConsumptions: TicketItemConsumptionSummary[] = rawTicketConsumptions
            .filter((cons) => cons.ticket_item_id === item.id)
            .map((cons) => ({
              id: cons.id,
              ticketItemId: cons.ticket_item_id,
              participantId: cons.participant_id,
              quantity: toNumber(cons.quantity),
              assignmentSource: cons.assignment_source,
              allocationStatus: cons.allocation_status,
              updatedAt: cons.updated_at,
            }));

          const quantity = toNumber(item.quantity);
          const allocation = buildTicketItemAllocationSummary({
            item: {
              id: item.id,
              ticketId: item.ticket_id,
              name: item.name,
              note: item.note,
              unitPriceCents: item.unit_price_cents,
              quantity,
              unitOfMeasure: item.unit_of_measure,
              grossTotalCents: item.gross_total_cents,
              lineDiscountCents: item.line_discount_cents,
              totalPriceCents: item.total_price_cents,
              promoLabel: item.promo_label,
              displayOrder: item.display_order,
            },
            consumptions: itemConsumptions,
            eligibleParticipantIds: eligibleIds,
          });

          return {
            id: item.id,
            ticketId: item.ticket_id,
            name: item.name,
            note: item.note,
            unitPriceCents: item.unit_price_cents,
            quantity,
            unitOfMeasure: item.unit_of_measure,
            grossTotalCents: item.gross_total_cents,
            lineDiscountCents: item.line_discount_cents,
            totalPriceCents: item.total_price_cents,
            promoLabel: item.promo_label,
            displayOrder: item.display_order,
            consumptions: itemConsumptions,
            allocation,
          };
        });

        const concepts: TicketAdditionalConceptSummary[] = (conceptsRes.data ?? [])
          .filter((concept) => concept.ticket_id === ticket.id)
          .map((concept) => ({
            id: concept.id,
            conceptType: concept.concept_type,
            label: concept.label,
            inputMode: concept.input_mode,
            percentageValue:
              concept.percentage_value !== null ? toNumber(concept.percentage_value) : null,
            amountCents: concept.amount_cents,
            distributionMethod: concept.distribution_method,
            manualAllocations: allocationsByConceptId.get(concept.id) ?? [],
          }));

        const revisions: TicketRevisionSummary[] = (revisionsRes.data ?? [])
          .filter((rev) => rev.ticket_id === ticket.id)
          .slice(0, 10)
          .map((rev) => ({
            id: rev.id,
            editedByParticipantId: rev.edited_by_participant_id,
            changeSummary: rev.change_summary,
            createdAt: rev.created_at,
          }));

        const latestOcrRow = (ocrRes.data ?? []).find((ocr) => ocr.ticket_id === ticket.id);

        return {
          id: ticket.id,
          roomId: ticket.room_id,
          createdByParticipantId: ticket.created_by_participant_id,
          title: ticket.title,
          merchantName: ticket.merchant_name,
          status: ticket.status,
          hasPhoto: Boolean(ticket.photo_storage_path && !ticket.photo_deleted_at),
          photoUrl: signedUrls[index] ?? null,
          photoMimeType: ticket.photo_mime_type,
          photoSizeBytes: ticket.photo_size_bytes,
          photoExpiresAt: ticket.photo_expires_at,
          ocrStatus: ticket.ocr_status,
          pricesIncludeVat: ticket.prices_include_vat,
          itemsSubtotalCents: ticket.items_subtotal_cents,
          declaredTotalCents: ticket.declared_total_cents,
          createdAt: ticket.created_at,
          updatedAt: ticket.updated_at,
          items,
          concepts,
          eligibleParticipantIds: eligibleIds,
          latestOcrExtraction: latestOcrRow ? mapOcrExtractionRow(latestOcrRow) : null,
          revisions,
        };
      });
    },

    async getTicketSummary(roomId, ticketId, isHost) {
      const tickets = await this.listRoomTickets(roomId, isHost);
      return tickets.find((t) => t.id === ticketId) ?? null;
    },

    async createTicket(input) {
      const { data, error } = await supabase.rpc("create_ticket", {
        p_room_id: input.roomId,
        p_title: input.title,
        p_status: input.status,
        p_merchant_name: input.merchantName ?? undefined,
        p_declared_total_cents: input.declaredTotalCents ?? undefined,
        p_items: input.items as unknown as Json,
        p_prices_include_vat: input.pricesIncludeVat,
        p_concepts: input.concepts as unknown as Json,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (typeof data !== "string") {
        throw new RoomRepositoryError("Invalid ticket identifier returned by create_ticket");
      }

      return data;
    },

    async uploadAndAttachPhoto({ ticketId, storagePath, bytes, mimeType }) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: mimeType });

      const { error: uploadError } = await supabase.storage
        .from(TICKET_PHOTOS_BUCKET)
        .upload(storagePath, blob, {
          contentType: mimeType,
          upsert: false,
        });

      if (uploadError) {
        throw new RoomRepositoryError(uploadError.message);
      }

      const { error: rpcError } = await supabase.rpc("attach_ticket_photo", {
        p_ticket_id: ticketId,
        p_storage_path: storagePath,
        p_mime_type: mimeType,
        p_size_bytes: bytes.byteLength,
      });

      if (rpcError) {
        await supabase.storage.from(TICKET_PHOTOS_BUCKET).remove([storagePath]);
        throw new RoomRepositoryError(rpcError.message, rpcError.code);
      }
    },

    async getSignedPhotoUrl(roomId, ticketId) {
      const { data: ticket, error } = await supabase
        .from("tickets")
        .select("photo_storage_path, photo_deleted_at")
        .eq("id", ticketId)
        .eq("room_id", roomId)
        .maybeSingle();

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (!ticket?.photo_storage_path || ticket.photo_deleted_at) {
        return null;
      }

      return generateSignedUrl(ticket.photo_storage_path);
    },

    async saveTicketReviewAndItems(input) {
      const { data, error } = await supabase.rpc("save_ticket_review_and_items", {
        p_ticket_id: input.ticketId,
        p_title: input.title,
        p_merchant_name: input.merchantName ?? undefined,
        p_declared_total_cents: input.declaredTotalCents ?? undefined,
        p_items: input.items as unknown as Json,
        p_concepts:
          input.concepts !== undefined && input.concepts !== null
            ? (input.concepts as unknown as Json)
            : undefined,
        p_publish: input.publish,
        p_force_delete_consumptions: input.forceDeleteConsumptions,
        p_change_summary: input.changeSummary,
        p_prices_include_vat:
          input.pricesIncludeVat !== undefined && input.pricesIncludeVat !== null
            ? input.pricesIncludeVat
            : undefined,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      const parsed = saveTicketReviewRpcResponseSchema.parse(data);
      if (!parsed.ok) {
        if (parsed.error === "consumptions_exist") {
          const count = parsed.consumptions_count ?? 1;
          return {
            ok: false,
            errorType: "consumptions_exist",
            consumptionsCount: count,
            message: `Hay ${count} consumo(s) asignado(s) en los productos que vas a eliminar. Confirma la acción si deseas liberar esos consumos.`,
          };
        }

        const assignedQty = toNumber(parsed.assigned_quantity);
        const requestedQty = toNumber(parsed.requested_quantity);
        return {
          ok: false,
          errorType: "below_assigned_consumptions",
          itemName: parsed.item_name ?? "Producto",
          assignedQuantity: assignedQty,
          requestedQuantity: requestedQty,
          message: `No puedes reducir "${parsed.item_name ?? "el producto"}" a ${requestedQty} porque ya hay ${assignedQty} asignado(s).`,
        };
      }

      return {
        ok: true,
        status: parsed.status as TicketStatus,
        deletedConsumptionsCount: parsed.deleted_consumptions_count,
      };
    },

    async setTicketStatus(ticketId, targetStatus) {
      const { error } = await supabase.rpc("set_ticket_status", {
        p_ticket_id: ticketId,
        p_target_status: targetStatus,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },

    async deleteTicketSafely(ticketId, confirmWithConsumptions) {
      const { data, error } = await supabase.rpc("delete_ticket_safely", {
        p_ticket_id: ticketId,
        p_confirm_with_consumptions: confirmWithConsumptions,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      const parsed = deleteTicketRpcResponseSchema.parse(data);
      if (!parsed.ok) {
        return {
          ok: false,
          errorType: "consumptions_exist",
          consumptionsCount: parsed.consumptions_count,
          message: `Este ticket tiene ${parsed.consumptions_count} consumo(s) registrado(s). Confirma su eliminación para borrar el ticket y liberar esos consumos.`,
        };
      }

      return {
        ok: true,
        releasedConsumptionsCount: parsed.released_consumptions_count,
      };
    },

    async upsertItemConsumption({ ticketItemId, participantId, quantity }) {
      const { data, error } = await supabase.rpc("upsert_item_consumption", {
        p_ticket_item_id: ticketItemId,
        p_participant_id: participantId,
        p_quantity: quantity,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return typeof data === "string" ? data : null;
    },
  };
}

export interface TicketAdminOcrAndGuestRepository {
  verifyHostTicketForOcr: (
    hostSupabase: SupabaseClient<Database>,
    roomId: string,
    ticketId: string,
  ) => Promise<{
    ticketId: string;
    roomId: string;
    roomCurrency: string;
    status: TicketStatus;
    photoStoragePath: string | null;
    photoMimeType: string | null;
  } | null>;
  downloadPhotoBytes: (storagePath: string) => Promise<Uint8Array | null>;
  setTicketOcrProcessing: (ticketId: string) => Promise<void>;
  recordTicketOcrExtraction: (params: {
    ticketId: string;
    ocrProvider: string;
    ocrRawPayload: Record<string, unknown> | null;
    aiModel: string | null;
    aiStructuredPayload: Record<string, unknown> | null;
    confidenceScore: number | null;
    ocrStatus: OcrStatus;
    errorMessage?: string | null;
    extractedMerchant?: string | null;
    extractedDeclaredTotalCents?: number | null;
    extractedPricesIncludeVat?: boolean | null;
    replaceDraftItems: boolean;
    concepts?: Array<{
      conceptType: "tax" | "discount" | "tip" | "other";
      label: string;
      inputMode: "fixed_amount" | "percentage";
      percentageValue: number | null;
      amountCents: number;
      distributionMethod: "proportional" | "equal" | "manual";
    }> | null;
    items: Array<{
      name: string;
      note: string | null;
      unitPriceCents: number;
      quantity: number;
      unitOfMeasure: string;
      grossTotalCents: number | null;
      lineDiscountCents: number;
      totalPriceCents: number;
      promoLabel: string | null;
    }>;
  }) => Promise<string>;
  getGuestRoomTickets: (sessionTokenHash: string, roomId: string) => Promise<TicketDetailSummary[]>;
  getGuestSignedPhotoUrl: (
    sessionTokenHash: string,
    roomId: string,
    ticketId: string,
  ) => Promise<string | null>;
  guestUpsertItemConsumption: (params: {
    sessionTokenHash: string;
    ticketItemId: string;
    quantity: number;
  }) => Promise<string | null>;
}

function mapGuestTicketRow(
  row: GuestTicketRpcRow,
  signedPhotoUrl: string | null,
): TicketDetailSummary {
  const eligibleIds = row.eligible_participant_ids;
  const items = row.items.map((item) => {
    const consumptions: TicketItemConsumptionSummary[] = item.consumptions.map((cons) => ({
      id: cons.id,
      ticketItemId: cons.ticket_item_id,
      participantId: cons.participant_id,
      quantity: toNumber(cons.quantity),
      assignmentSource: cons.assignment_source,
      allocationStatus: cons.allocation_status,
      updatedAt: cons.updated_at,
    }));

    const quantity = toNumber(item.quantity);
    const allocation = buildTicketItemAllocationSummary({
      item: {
        id: item.id,
        ticketId: item.ticket_id,
        name: item.name,
        note: item.note,
        unitPriceCents: item.unit_price_cents,
        quantity,
        unitOfMeasure: item.unit_of_measure,
        grossTotalCents: item.gross_total_cents,
        lineDiscountCents: item.line_discount_cents,
        totalPriceCents: item.total_price_cents,
        promoLabel: item.promo_label,
        displayOrder: item.display_order,
      },
      consumptions,
      eligibleParticipantIds: eligibleIds,
    });

    return {
      id: item.id,
      ticketId: item.ticket_id,
      name: item.name,
      note: item.note,
      unitPriceCents: item.unit_price_cents,
      quantity,
      unitOfMeasure: item.unit_of_measure,
      grossTotalCents: item.gross_total_cents,
      lineDiscountCents: item.line_discount_cents,
      totalPriceCents: item.total_price_cents,
      promoLabel: item.promo_label,
      displayOrder: item.display_order,
      consumptions,
      allocation,
    };
  });

  return {
    id: row.id,
    roomId: row.room_id,
    createdByParticipantId: row.created_by_participant_id,
    title: row.title,
    merchantName: row.merchant_name,
    status: row.status,
    hasPhoto: Boolean(row.photo_storage_path),
    photoUrl: signedPhotoUrl,
    photoMimeType: row.photo_mime_type,
    photoSizeBytes: row.photo_size_bytes,
    photoExpiresAt: row.photo_expires_at,
    ocrStatus: row.ocr_status,
    pricesIncludeVat: row.prices_include_vat,
    itemsSubtotalCents: row.items_subtotal_cents,
    declaredTotalCents: row.declared_total_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
    concepts: row.concepts.map((concept) => ({
      id: concept.id,
      conceptType: concept.concept_type,
      label: concept.label,
      inputMode: concept.input_mode,
      percentageValue:
        concept.percentage_value !== null ? toNumber(concept.percentage_value) : null,
      amountCents: concept.amount_cents,
      distributionMethod: concept.distribution_method,
      manualAllocations: (concept.manual_allocations ?? []).map((alloc) => ({
        participantId: alloc.participant_id,
        amountCents: alloc.amount_cents,
      })),
    })),
    eligibleParticipantIds: eligibleIds,
    latestOcrExtraction: null,
    revisions: [],
  };
}

export function createTicketAdminOcrAndGuestRepository(): TicketAdminOcrAndGuestRepository {
  return {
    async verifyHostTicketForOcr(hostSupabase, roomId, ticketId) {
      const [roomRes, ticketRes] = await Promise.all([
        hostSupabase
          .from("rooms")
          .select("id, currency, host_user_id")
          .eq("id", roomId)
          .maybeSingle(),
        hostSupabase
          .from("tickets")
          .select("id, room_id, status, photo_storage_path, photo_mime_type, photo_deleted_at")
          .eq("id", ticketId)
          .eq("room_id", roomId)
          .maybeSingle(),
      ]);

      if (roomRes.error || ticketRes.error || !roomRes.data || !ticketRes.data) {
        return null;
      }

      // Confirm caller is actually the room host via RLS-readable own user row
      const { data: userRow } = await hostSupabase
        .from("users")
        .select("id")
        .eq("id", roomRes.data.host_user_id)
        .maybeSingle();

      if (!userRow) {
        return null;
      }

      return {
        ticketId: ticketRes.data.id,
        roomId: ticketRes.data.room_id,
        roomCurrency: roomRes.data.currency,
        status: ticketRes.data.status,
        photoStoragePath: ticketRes.data.photo_deleted_at
          ? null
          : ticketRes.data.photo_storage_path,
        photoMimeType: ticketRes.data.photo_mime_type,
      };
    },

    async downloadPhotoBytes(storagePath) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.storage.from(TICKET_PHOTOS_BUCKET).download(storagePath);
      if (error || !data) {
        return null;
      }
      const buffer = await data.arrayBuffer();
      return new Uint8Array(buffer);
    },

    async setTicketOcrProcessing(ticketId) {
      const admin = createAdminSupabaseClient();
      const { error } = await admin.rpc("set_ticket_ocr_processing", {
        p_ticket_id: ticketId,
      });
      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }
    },

    async recordTicketOcrExtraction(params) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("record_ticket_ocr_extraction", {
        p_ticket_id: params.ticketId,
        p_ocr_provider: params.ocrProvider,
        p_ocr_raw_payload: (params.ocrRawPayload ?? undefined) as Json | undefined,
        p_ai_model: params.aiModel ?? undefined,
        p_ai_structured_payload: (params.aiStructuredPayload ?? undefined) as Json | undefined,
        p_confidence_score: params.confidenceScore ?? undefined,
        p_ocr_status: params.ocrStatus,
        p_error_message: params.errorMessage ?? undefined,
        p_extracted_merchant: params.extractedMerchant ?? undefined,
        p_extracted_declared_total_cents: params.extractedDeclaredTotalCents ?? undefined,
        p_replace_draft_items: params.replaceDraftItems,
        p_items: params.items as unknown as Json,
        p_extracted_prices_include_vat:
          params.extractedPricesIncludeVat !== undefined &&
          params.extractedPricesIncludeVat !== null
            ? params.extractedPricesIncludeVat
            : undefined,
        p_concepts:
          params.concepts !== undefined && params.concepts !== null
            ? (params.concepts as unknown as Json)
            : undefined,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (typeof data !== "string") {
        throw new RoomRepositoryError(
          "Invalid extraction id returned by record_ticket_ocr_extraction",
        );
      }

      return data;
    },

    async getGuestRoomTickets(sessionTokenHash, roomId) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("get_guest_room_tickets", {
        p_session_token_hash: sessionTokenHash,
        p_room_id: roomId,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      if (!data) {
        return [];
      }

      const rows = guestTicketRpcListSchema.parse(data);
      const signedUrls = await Promise.all(
        rows.map(async (row) => {
          if (!row.photo_storage_path) return null;
          const res = await admin.storage
            .from(TICKET_PHOTOS_BUCKET)
            .createSignedUrl(row.photo_storage_path, SIGNED_URL_TTL_SECONDS);
          return res.data?.signedUrl ?? null;
        }),
      );

      return rows.map((row, index) => mapGuestTicketRow(row, signedUrls[index] ?? null));
    },

    async getGuestSignedPhotoUrl(sessionTokenHash, roomId, ticketId) {
      const tickets = await this.getGuestRoomTickets(sessionTokenHash, roomId);
      const match = tickets.find((t) => t.id === ticketId);
      return match?.photoUrl ?? null;
    },

    async guestUpsertItemConsumption({ sessionTokenHash, ticketItemId, quantity }) {
      const admin = createAdminSupabaseClient();
      const { data, error } = await admin.rpc("guest_upsert_item_consumption", {
        p_session_token_hash: sessionTokenHash,
        p_ticket_item_id: ticketItemId,
        p_quantity: quantity,
      });

      if (error) {
        throw new RoomRepositoryError(error.message, error.code);
      }

      return typeof data === "string" ? data : null;
    },
  };
}
