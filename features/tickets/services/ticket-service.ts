import { ZodError } from "zod";
import { computePercentageAmountCents } from "@/features/balances/services/amount-calculator";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import {
  createTicketInputSchema,
  deleteTicketInputSchema,
  runTicketOcrInputSchema,
  saveTicketReviewInputSchema,
  setTicketStatusInputSchema,
  upsertItemConsumptionInputSchema,
} from "@/features/tickets/schemas/ticket.schema";
import { validateTicketPhotoBuffer } from "@/features/tickets/services/ticket-photo-validation";
import type {
  DeleteTicketResult,
  OcrStatus,
  SaveTicketReviewResult,
  TicketDetailSummary,
} from "@/features/tickets/types/ticket-domain";
import type { DeepSeekStructureResult } from "@/services/ai/deepseek-ticket-parser";
import type { OcrExtractionResult, OcrImageInput } from "@/services/ocr/types";
import type { ActionResult } from "@/types/common";

export interface TicketServiceContext {
  internalUserId: string;
}

export interface TicketServiceRepo {
  createTicket: (input: ReturnType<typeof createTicketInputSchema.parse>) => Promise<string>;
  saveTicketReviewAndItems: (
    input: ReturnType<typeof saveTicketReviewInputSchema.parse>,
  ) => Promise<SaveTicketReviewResult>;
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

export interface TicketServiceDeps {
  getContext: () => Promise<TicketServiceContext | null>;
  repo: TicketServiceRepo;
}

export interface RunTicketOcrDeps {
  getTicketForHostOcr: (
    roomId: string,
    ticketId: string,
  ) => Promise<{
    ticketId: string;
    roomId: string;
    roomCurrency: string;
    status: string;
    photoStoragePath: string | null;
  } | null>;
  downloadPhotoBytes: (storagePath: string) => Promise<Uint8Array | null>;
  setTicketOcrProcessing: (ticketId: string) => Promise<void>;
  extractOcrText: (input: OcrImageInput) => Promise<OcrExtractionResult>;
  structureOcrText: (
    ocrText: string,
    roomCurrency: string,
    extraWarnings?: readonly string[],
  ) => Promise<DeepSeekStructureResult>;
  recordExtraction: (params: {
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
}

function formatZodIssue(error: ZodError): string {
  return error.issues[0]?.message ?? "Los datos del ticket no son válidos.";
}

export function mapTicketSqlError(error: unknown, fallbackMessage: string): string {
  const message = error instanceof RoomRepositoryError ? error.message.toLowerCase() : "";

  if (message.includes("only room host")) {
    return "Solo el anfitrión de la sala puede realizar esta acción sobre el ticket.";
  }
  if (message.includes("immutable")) {
    return "La sala está bloqueada o finalizada y no admite modificaciones.";
  }
  if (message.includes("not active for consumptions")) {
    return "Este ticket no admite cambios de consumos en su estado actual.";
  }
  if (message.includes("exceeds available item quantity")) {
    return "No puedes superar la cantidad disponible de este producto.";
  }
  if (message.includes("only modify their own consumptions")) {
    return "Solo puedes modificar tus propios consumos.";
  }
  if (message.includes("not eligible")) {
    return "No estás habilitado para participar o consumir en este ticket.";
  }
  if (message.includes("not an active member")) {
    return "Tu participación en la sala no está activa.";
  }
  if (message.includes("locked")) {
    return "El ticket está bloqueado y no puede editarse en este estado.";
  }
  if (message.includes("ocr is running")) {
    return "Espera a que finalice el análisis OCR antes de cambiar el estado.";
  }
  if (message.includes("without at least one item")) {
    return "Añade al menos un producto antes de publicar el ticket.";
  }
  if (message.includes("below already assigned consumptions")) {
    return "No puedes reducir la cantidad por debajo de los consumos ya asignados.";
  }
  if (message.includes("percentage tax concept")) {
    return "No se puede añadir un IVA porcentual adicional si los precios ya incluyen IVA.";
  }
  if (message.includes("not found")) {
    return "No encontramos el ticket o producto solicitado.";
  }

  return fallbackMessage;
}

function reconcileConceptsForItemsSubtotal(
  concepts: ReturnType<typeof createTicketInputSchema.parse>["concepts"],
  items: ReadonlyArray<{ totalPriceCents: number }>,
): ReturnType<typeof createTicketInputSchema.parse>["concepts"] {
  const itemsSubtotalCents = items.reduce((acc, item) => acc + item.totalPriceCents, 0);
  return concepts.map((concept) => {
    if (
      concept.inputMode === "percentage" &&
      concept.percentageValue !== undefined &&
      concept.percentageValue !== null
    ) {
      return {
        ...concept,
        amountCents: computePercentageAmountCents(itemsSubtotalCents, concept.percentageValue),
      };
    }
    return concept;
  });
}

export async function createTicketService(
  rawInput: unknown,
  deps: TicketServiceDeps,
): Promise<ActionResult<{ ticketId: string }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para crear tickets." };
  }

  const parsed = createTicketInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  const normalizedInput = {
    ...parsed.data,
    concepts: parsed.data.pricesIncludeVat
      ? parsed.data.concepts.filter((concept) => concept.conceptType !== "tax")
      : reconcileConceptsForItemsSubtotal(parsed.data.concepts, parsed.data.items),
  };

  try {
    const ticketId = await deps.repo.createTicket(normalizedInput);
    return { ok: true, data: { ticketId } };
  } catch (error) {
    return {
      ok: false,
      error: mapTicketSqlError(error, "No se pudo crear el ticket."),
    };
  }
}

export async function saveTicketReviewService(
  rawInput: unknown,
  deps: TicketServiceDeps,
): Promise<ActionResult<SaveTicketReviewResult>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para editar tickets." };
  }

  const parsed = saveTicketReviewInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  const normalizedConcepts = parsed.data.concepts
    ? parsed.data.pricesIncludeVat === true
      ? parsed.data.concepts.filter((concept) => concept.conceptType !== "tax")
      : reconcileConceptsForItemsSubtotal(parsed.data.concepts, parsed.data.items)
    : parsed.data.concepts;

  try {
    const result = await deps.repo.saveTicketReviewAndItems({
      ...parsed.data,
      concepts: normalizedConcepts,
    });
    return { ok: true, data: result };
  } catch (error) {
    return {
      ok: false,
      error: mapTicketSqlError(error, "No se pudo guardar la revisión del ticket."),
    };
  }
}

export async function setTicketStatusService(
  rawInput: unknown,
  deps: TicketServiceDeps,
): Promise<ActionResult<{ status: "active" | "ready" | "locked" }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para cambiar el estado del ticket." };
  }

  const parsed = setTicketStatusInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    await deps.repo.setTicketStatus(parsed.data.ticketId, parsed.data.targetStatus);
    return { ok: true, data: { status: parsed.data.targetStatus } };
  } catch (error) {
    return {
      ok: false,
      error: mapTicketSqlError(error, "No se pudo actualizar el estado del ticket."),
    };
  }
}

export async function deleteTicketService(
  rawInput: unknown,
  deps: TicketServiceDeps,
): Promise<ActionResult<DeleteTicketResult>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para eliminar tickets." };
  }

  const parsed = deleteTicketInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const result = await deps.repo.deleteTicketSafely(
      parsed.data.ticketId,
      parsed.data.confirmWithConsumptions,
    );
    return { ok: true, data: result };
  } catch (error) {
    return {
      ok: false,
      error: mapTicketSqlError(error, "No se pudo eliminar el ticket."),
    };
  }
}

export async function upsertItemConsumptionService(
  rawInput: unknown,
  deps: TicketServiceDeps,
): Promise<ActionResult<{ consumptionId: string | null }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para registrar consumos." };
  }

  const parsed = upsertItemConsumptionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  if (!parsed.data.participantId) {
    return { ok: false, error: "Falta identificar al participante del consumo." };
  }

  try {
    const consumptionId = await deps.repo.upsertItemConsumption({
      ticketItemId: parsed.data.ticketItemId,
      participantId: parsed.data.participantId,
      quantity: parsed.data.quantity,
    });
    return { ok: true, data: { consumptionId } };
  } catch (error) {
    return {
      ok: false,
      error: mapTicketSqlError(error, "No se pudo guardar el consumo."),
    };
  }
}

export async function guestUpsertItemConsumptionService(
  rawInput: unknown,
  deps: {
    sessionTokenHash: string;
    guestUpsert: (params: {
      sessionTokenHash: string;
      ticketItemId: string;
      quantity: number;
    }) => Promise<string | null>;
  },
): Promise<ActionResult<{ consumptionId: string | null }>> {
  const parsed = upsertItemConsumptionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    const consumptionId = await deps.guestUpsert({
      sessionTokenHash: deps.sessionTokenHash,
      ticketItemId: parsed.data.ticketItemId,
      quantity: parsed.data.quantity,
    });
    return { ok: true, data: { consumptionId } };
  } catch (error) {
    return {
      ok: false,
      error: mapTicketSqlError(error, "No se pudo guardar tu consumo como invitado."),
    };
  }
}

export async function runTicketOcrService(
  rawInput: unknown,
  deps: RunTicketOcrDeps,
): Promise<
  ActionResult<{
    extractionId: string;
    extractedItemsCount: number;
    warnings: string[];
  }>
> {
  const parsed = runTicketOcrInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  const { roomId, ticketId, replaceDraftItems } = parsed.data;
  const ticketMeta = await deps.getTicketForHostOcr(roomId, ticketId);
  if (!ticketMeta) {
    return {
      ok: false,
      error: "Solo el anfitrión de la sala puede ejecutar OCR sobre este ticket.",
    };
  }

  if (ticketMeta.status === "locked") {
    return {
      ok: false,
      error: "No se puede analizar con OCR un ticket bloqueado.",
    };
  }

  if (ticketMeta.status === "ocr_processing") {
    return {
      ok: false,
      error: "Ya hay un análisis DeepSeek OCR en curso para este ticket.",
    };
  }

  if (!ticketMeta.photoStoragePath) {
    return {
      ok: false,
      error: "Sube primero una fotografía o PDF del ticket antes de ejecutar el OCR.",
    };
  }

  const bytes = await deps.downloadPhotoBytes(ticketMeta.photoStoragePath);
  if (!bytes) {
    return {
      ok: false,
      error: "No se pudo descargar el archivo privado del ticket para analizarlo.",
    };
  }

  const validatedFile = validateTicketPhotoBuffer({ bytes });
  if (!validatedFile.ok) {
    return { ok: false, error: validatedFile.error };
  }

  try {
    await deps.setTicketOcrProcessing(ticketId);
  } catch (error) {
    return {
      ok: false,
      error: mapTicketSqlError(error, "No se pudo iniciar el procesamiento OCR del ticket."),
    };
  }

  try {
    const ocrResult = await deps.extractOcrText({
      bytes,
      mimeType: validatedFile.file.mimeType,
      extension: validatedFile.file.extension,
      purpose: "rich_layout_recognition",
    });

    if (!ocrResult.ok) {
      await deps.recordExtraction({
        ticketId,
        ocrProvider: "deepseek",
        ocrRawPayload: ocrResult.rawPayload ?? null,
        aiModel: null,
        aiStructuredPayload: null,
        confidenceScore: null,
        ocrStatus: "failed",
        errorMessage: ocrResult.error,
        replaceDraftItems: false,
        items: [],
      });

      return { ok: false, error: ocrResult.error };
    }

    const baseOcrPayload: Record<string, unknown> = {
      extractionId: ocrResult.extractionId,
      purpose: ocrResult.purpose,
      pageCount: ocrResult.pageCount,
      isIncomplete: ocrResult.isIncomplete,
      incompletePages: ocrResult.incompletePages,
      rawText: ocrResult.rawText,
      providerMeta: ocrResult.rawPayload,
    };

    const aiResult = await deps.structureOcrText(
      ocrResult.rawText,
      ticketMeta.roomCurrency,
      ocrResult.warnings,
    );

    if (!aiResult.ok) {
      await deps.recordExtraction({
        ticketId,
        ocrProvider: ocrResult.provider,
        ocrRawPayload: baseOcrPayload,
        aiModel: "deepseek-flash",
        aiStructuredPayload:
          ocrResult.warnings.length > 0
            ? {
                warnings: ocrResult.warnings,
                rawStructured: aiResult.rawStructuredPayload ?? null,
              }
            : (aiResult.rawStructuredPayload ?? null),
        confidenceScore: null,
        ocrStatus: "failed",
        errorMessage: aiResult.error,
        replaceDraftItems: false,
        items: [],
      });

      return { ok: false, error: aiResult.error };
    }

    const structured = aiResult.data;
    const isIncomplete = ocrResult.isIncomplete;
    const incompleteError = isIncomplete
      ? `Extracción OCR incompleta en página(s) ${ocrResult.incompletePages.join(", ")} (finish_reason=length). Revisa los productos manualmente.`
      : null;

    const extractionId = await deps.recordExtraction({
      ticketId,
      ocrProvider: ocrResult.provider,
      ocrRawPayload: baseOcrPayload,
      aiModel: structured.aiModel,
      aiStructuredPayload: {
        warnings: structured.warnings,
        detectedCurrency: structured.detectedCurrency,
        declaredTotalCents: structured.declaredTotalCents,
        pricesIncludeVat: structured.pricesIncludeVat,
        vatPercentage: structured.vatPercentage,
        itemsSubtotalCents: structured.itemsSubtotalCents,
        subtotalDeltaCents: structured.subtotalDeltaCents,
        items: structured.items,
        concepts: structured.concepts,
      },
      confidenceScore: structured.confidenceScore,
      ocrStatus: isIncomplete ? "failed" : "completed",
      errorMessage: incompleteError,
      extractedMerchant: structured.merchantName,
      extractedDeclaredTotalCents: structured.declaredTotalCents,
      extractedPricesIncludeVat: isIncomplete ? null : structured.pricesIncludeVat,
      replaceDraftItems: isIncomplete ? false : replaceDraftItems,
      concepts: isIncomplete ? null : structured.concepts,
      items: isIncomplete
        ? []
        : structured.items.map((item) => ({
            name: item.name,
            note: item.note,
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity,
            unitOfMeasure: item.unitOfMeasure,
            grossTotalCents: item.grossTotalCents,
            lineDiscountCents: item.lineDiscountCents,
            totalPriceCents: item.totalPriceCents,
            promoLabel: item.promoLabel,
          })),
    });

    if (isIncomplete) {
      return {
        ok: false,
        error: incompleteError ?? "La extracción OCR quedó incompleta y requiere revisión manual.",
      };
    }

    return {
      ok: true,
      data: {
        extractionId,
        extractedItemsCount: structured.items.length,
        warnings: structured.warnings,
      },
    };
  } catch {
    await deps
      .recordExtraction({
        ticketId,
        ocrProvider: "deepseek",
        ocrRawPayload: null,
        aiModel: null,
        aiStructuredPayload: null,
        confidenceScore: null,
        ocrStatus: "failed",
        errorMessage: "Error inesperado durante el análisis DeepSeek OCR.",
        replaceDraftItems: false,
        items: [],
      })
      .catch(() => undefined);

    return {
      ok: false,
      error: "Ocurrió un error inesperado al procesar el ticket con DeepSeek OCR.",
    };
  }
}

export function filterVisibleTicketsForParticipant(
  tickets: readonly TicketDetailSummary[],
  isHost: boolean,
): TicketDetailSummary[] {
  if (isHost) {
    return [...tickets];
  }
  return tickets.filter(
    (ticket) =>
      ticket.status === "active" || ticket.status === "ready" || ticket.status === "locked",
  );
}
