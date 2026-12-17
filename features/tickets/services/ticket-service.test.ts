import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import { buildTicketItemAllocationSummary } from "@/features/tickets/services/ticket-allocation-summary";
import {
  buildTicketPhotoStoragePath,
  MAX_TICKET_PHOTO_BYTES,
  validateTicketPhotoBuffer,
} from "@/features/tickets/services/ticket-photo-validation";
import {
  createTicketService,
  deleteTicketService,
  filterVisibleTicketsForParticipant,
  guestUpsertItemConsumptionService,
  runTicketOcrService,
  saveTicketReviewService,
  upsertItemConsumptionService,
  type TicketServiceDeps,
} from "@/features/tickets/services/ticket-service";
import {
  buildVatTaxConceptDraft,
  calculateTicketParticipantTaxBreakdown,
  computeTicketTaxSummary,
  extractTicketTaxSummary,
  mergeVatConceptIntoConcepts,
  normalizeVatPercentage,
} from "@/features/tickets/services/ticket-tax";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";
import {
  normalizeAiTicketExtraction,
  resolveDeepSeekChatEndpoint,
  structureReceiptTextWithDeepSeek,
} from "@/services/ai/deepseek-ticket-parser";
import {
  extractTextWithDeepSeekOcr,
  resolveDeepSeekOcrEndpoint,
} from "@/services/ocr/deepseek-ocr-provider";

const ROOM_UUID = "11111111-1111-4111-8111-111111111111";
const TICKET_UUID = "22222222-2222-4222-8222-222222222222";
const ITEM_UUID = "33333333-3333-4333-8333-333333333333";
const PART_A_UUID = "44444444-4444-4444-8444-444444444444";
const PART_B_UUID = "55555555-5555-4555-8555-555555555555";
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 4, 5, 6, 7]);

function makeTicketSummary(overrides: Partial<TicketDetailSummary> = {}): TicketDetailSummary {
  return {
    id: TICKET_UUID,
    roomId: ROOM_UUID,
    createdByParticipantId: PART_A_UUID,
    title: "Ticket prueba",
    merchantName: null,
    status: "active",
    hasPhoto: false,
    photoUrl: null,
    photoMimeType: null,
    photoSizeBytes: null,
    photoExpiresAt: null,
    ocrStatus: "none",
    pricesIncludeVat: true,
    itemsSubtotalCents: 1000,
    declaredTotalCents: 1000,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
    items: [],
    concepts: [],
    eligibleParticipantIds: [PART_A_UUID, PART_B_UUID],
    latestOcrExtraction: null,
    revisions: [],
    ...overrides,
  };
}

function makeTicketDeps(): TicketServiceDeps {
  return {
    getContext: async () => ({ internalUserId: "user-internal-1" }),
    repo: {
      createTicket: async () => TICKET_UUID,
      saveTicketReviewAndItems: async () => ({
        ok: true,
        status: "active",
        deletedConsumptionsCount: 0,
      }),
      setTicketStatus: async () => undefined,
      deleteTicketSafely: async () => ({ ok: true, releasedConsumptionsCount: 0 }),
      upsertItemConsumption: async () => "cons-uuid-1",
    },
  };
}

describe("validateTicketPhotoBuffer & storage paths", () => {
  it("acepta bytes mágicos reales JPEG/PNG/WebP/PDF y rechaza falsificaciones o tamaños excesivos", () => {
    const validJpeg = validateTicketPhotoBuffer({
      bytes: JPEG_BYTES,
      reportedMimeType: "image/jpeg",
      fileName: "ticket.jpg",
    });
    assert.equal(validJpeg.ok, true);
    if (validJpeg.ok) {
      assert.equal(validJpeg.file.mimeType, "image/jpeg");
      assert.equal(validJpeg.file.extension, "jpg");
    }

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0]);
    const validPdf = validateTicketPhotoBuffer({
      bytes: pdfBytes,
      reportedMimeType: "application/pdf",
      fileName: "factura.pdf",
    });
    assert.equal(validPdf.ok, true);

    const fakeJpegWithPngHeader = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    assert.equal(
      validateTicketPhotoBuffer({
        bytes: fakeJpegWithPngHeader,
        reportedMimeType: "image/jpeg",
        fileName: "spoof.jpg",
      }).ok,
      false,
    );

    const textBytes = new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74, 0x3e, 0, 0, 0, 0]);
    assert.equal(validateTicketPhotoBuffer({ bytes: textBytes, fileName: "bad.jpg" }).ok, false);
    assert.equal(validateTicketPhotoBuffer({ bytes: new Uint8Array(0) }).ok, false);

    const tooLarge = new Uint8Array(MAX_TICKET_PHOTO_BYTES + 1);
    tooLarge[0] = 0xff;
    tooLarge[1] = 0xd8;
    tooLarge[2] = 0xff;
    assert.equal(validateTicketPhotoBuffer({ bytes: tooLarge }).ok, false);

    assert.equal(
      buildTicketPhotoStoragePath({
        roomId: ROOM_UUID,
        ticketId: TICKET_UUID,
        assetUuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        extension: "webp",
      }),
      `rooms/${ROOM_UUID}/tickets/${TICKET_UUID}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`,
    );
  });
});

describe("DeepSeek OCR & DeepSeek Flash structuring", () => {
  it("construye correctamente las URLs oficiales de OCR y Chat sin duplicar /v1", () => {
    assert.equal(
      resolveDeepSeekOcrEndpoint("https://api.deepseek.com"),
      "https://api.deepseek.com/v1/tools/ocr",
    );
    assert.equal(
      resolveDeepSeekOcrEndpoint("https://api.deepseek.com/v1/"),
      "https://api.deepseek.com/v1/tools/ocr",
    );
    assert.equal(
      resolveDeepSeekChatEndpoint("https://api.deepseek.com/"),
      "https://api.deepseek.com/chat/completions",
    );
  });

  it("rechaza falta de credenciales sin simular resultados y procesa OCR válido de 1 página", async () => {
    const missingKey = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      { apiKey: "" },
    );
    assert.equal(missingKey.ok, false);
    if (!missingKey.ok) {
      assert.equal(missingKey.reason, "not_configured");
    }

    const missingAiKey = await structureReceiptTextWithDeepSeek("PIZZA 10.00", "EUR", {
      apiKey: "",
    });
    assert.equal(missingAiKey.ok, false);
    if (!missingAiKey.ok) {
      assert.equal(missingAiKey.reason, "not_configured");
    }

    let capturedUrl = "";
    let capturedAuth = "";
    let capturedPurpose = "";
    const singlePage = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk-test-123",
        baseUrl: "https://api.deepseek.com/v1/",
        fetchImpl: async (url, init) => {
          capturedUrl = String(url);
          capturedAuth =
            init?.headers && !Array.isArray(init.headers) && !(init.headers instanceof Headers)
              ? String((init.headers as Record<string, string>).Authorization ?? "")
              : "";
          const bodyForm = init?.body as FormData;
          capturedPurpose = String(bodyForm.get("purpose") ?? "");
          assert.equal(bodyForm.has("file"), true);
          assert.equal(bodyForm.has("model"), false);
          return new Response(
            JSON.stringify({
              id: "ocr-123",
              object: "ocr.result",
              purpose: "rich_layout_recognition",
              page_count: 1,
              pages: [
                {
                  index: 0,
                  text: "PIZZA MARGARITA 2 x 12.00 = 24.00\nTOTAL 24.00 EUR",
                  finish_reason: "stop",
                },
              ],
              usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
    );

    assert.equal(capturedUrl, "https://api.deepseek.com/v1/tools/ocr");
    assert.equal(capturedAuth, "Bearer sk-test-123");
    assert.equal(capturedPurpose, "rich_layout_recognition");
    assert.equal(singlePage.ok, true);
    if (singlePage.ok) {
      assert.equal(singlePage.provider, "deepseek");
      assert.equal(singlePage.extractionId, "ocr-123");
      assert.equal(singlePage.pageCount, 1);
      assert.equal(singlePage.isIncomplete, false);
      assert.match(singlePage.rawText, /PIZZA MARGARITA/);
    }
  });

  it("consolida múltiples páginas en orden, detecta respuesta vacía y detecta finish_reason=length", async () => {
    const multiPage = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "application/pdf", extension: "pdf" },
      {
        apiKey: "sk-test",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              id: "ocr-multi",
              page_count: 2,
              pages: [
                { index: 1, text: "Segunda página: TOTAL 30.00", finish_reason: "stop" },
                { index: 0, text: "Primera página: Entrante 10.00", finish_reason: "stop" },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
    );
    assert.equal(multiPage.ok, true);
    if (multiPage.ok) {
      assert.equal(multiPage.pageCount, 2);
      assert.equal(
        multiPage.rawText,
        "Primera página: Entrante 10.00\n\nSegunda página: TOTAL 30.00",
      );
      assert.equal(multiPage.isIncomplete, false);
    }

    const emptyOcr = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk-test",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              id: "ocr-empty",
              page_count: 1,
              pages: [{ index: 0, text: "   \n ", finish_reason: "stop" }],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
    );
    assert.equal(emptyOcr.ok, false);
    if (!emptyOcr.ok) {
      assert.equal(emptyOcr.reason, "empty_text");
    }

    const lengthTruncated = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk-test",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              id: "ocr-trunc",
              page_count: 2,
              pages: [
                { index: 0, text: "Pan 1.50", finish_reason: "stop" },
                { index: 1, text: "Queso 4.2", finish_reason: "length" },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
    );
    assert.equal(lengthTruncated.ok, true);
    if (lengthTruncated.ok) {
      assert.equal(lengthTruncated.isIncomplete, true);
      assert.deepEqual(lengthTruncated.incompletePages, [2]);
      assert.equal(lengthTruncated.warnings.length, 1);
    }
  });

  it("gestiona errores 401, 400, 413, 429, 503, timeouts y JSON inválido con reintentos acotados", async () => {
    const authErr = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "bad",
        maxRetries: 1,
        retryDelayMs: 0,
        fetchImpl: async () => new Response("Unauthorized", { status: 401 }),
      },
    );
    assert.equal(authErr.ok, false);
    if (!authErr.ok) assert.equal(authErr.reason, "auth_error");

    const badReq = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk",
        maxRetries: 1,
        retryDelayMs: 0,
        fetchImpl: async () => new Response("Bad request", { status: 400 }),
      },
    );
    assert.equal(badReq.ok, false);
    if (!badReq.ok) assert.equal(badReq.reason, "invalid_file");

    const tooLargeErr = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk",
        maxRetries: 1,
        retryDelayMs: 0,
        fetchImpl: async () => new Response("Too large", { status: 413 }),
      },
    );
    assert.equal(tooLargeErr.ok, false);
    if (!tooLargeErr.ok) assert.equal(tooLargeErr.reason, "payload_too_large");

    let rateLimitCalls = 0;
    const rateLimited = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk",
        maxRetries: 1,
        retryDelayMs: 0,
        fetchImpl: async () => {
          rateLimitCalls += 1;
          return new Response("Too Many Requests", { status: 429 });
        },
      },
    );
    assert.equal(rateLimitCalls, 2);
    assert.equal(rateLimited.ok, false);
    if (!rateLimited.ok) assert.equal(rateLimited.reason, "rate_limited");

    let unavailableCalls = 0;
    const recovered503 = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk",
        maxRetries: 1,
        retryDelayMs: 0,
        fetchImpl: async () => {
          unavailableCalls += 1;
          if (unavailableCalls === 1) {
            return new Response("Unavailable", { status: 503 });
          }
          return new Response(
            JSON.stringify({
              id: "ocr-recovered",
              page_count: 1,
              pages: [{ index: 0, text: "Agua 1.00", finish_reason: "stop" }],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
    );
    assert.equal(unavailableCalls, 2);
    assert.equal(recovered503.ok, true);

    const persistent503 = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk",
        maxRetries: 1,
        retryDelayMs: 0,
        fetchImpl: async () => new Response("Service Unavailable", { status: 503 }),
      },
    );
    assert.equal(persistent503.ok, false);
    if (!persistent503.ok) assert.equal(persistent503.reason, "provider_error");

    const timeoutErr = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk",
        maxRetries: 0,
        fetchImpl: async () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          throw err;
        },
      },
    );
    assert.equal(timeoutErr.ok, false);
    if (!timeoutErr.ok) assert.equal(timeoutErr.reason, "timeout");

    const malformedJson = await extractTextWithDeepSeekOcr(
      { bytes: JPEG_BYTES, mimeType: "image/jpeg", extension: "jpg" },
      {
        apiKey: "sk",
        fetchImpl: async () => new Response("not-json", { status: 200 }),
      },
    );
    assert.equal(malformedJson.ok, false);
    if (!malformedJson.ok) assert.equal(malformedJson.reason, "invalid_response");

    const invalidAi = await structureReceiptTextWithDeepSeek("PIZZA 10.00", "EUR", {
      apiKey: "ds-key",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "{not-json" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    assert.equal(invalidAi.ok, false);
    if (!invalidAi.ok) {
      assert.equal(invalidAi.reason, "invalid_ai_output");
    }
  });

  it("reconcilia importes en céntimos enteros y detecta precios ambiguos, descuadres y divisas", () => {
    const normalized = normalizeAiTicketExtraction(
      {
        merchantName: "Bistró Central",
        currency: "USD",
        declaredTotal: 15.0,
        confidenceScore: 0.85,
        items: [
          {
            name: "Café",
            quantity: 2,
            unitOfMeasure: "portion",
            unitPrice: 4.0,
            lineDiscount: 0,
            totalPrice: 6.0, // Ambiguous: 2 * 4 != 6 without promoLabel
          },
          {
            name: "Tarta",
            quantity: 1,
            unitOfMeasure: "unit",
            unitPrice: 7.0,
            lineDiscount: 0,
            totalPrice: 7.0,
          },
        ],
        concepts: [],
        warnings: [],
      },
      "EUR",
    );

    assert.equal(normalized.ok, true);
    if (normalized.ok) {
      assert.equal(normalized.data.itemsSubtotalCents, 1300);
      assert.equal(normalized.data.declaredTotalCents, 1500);
      assert.equal(normalized.data.subtotalDeltaCents, 200);
      assert.equal(
        normalized.data.warnings.some((w) => w.includes('Revisa el importe de "Café"')),
        true,
      );
      assert.equal(
        normalized.data.warnings.some((w) => w.includes("Descuadre detectado")),
        true,
      );
      assert.equal(
        normalized.data.warnings.some((w) => w.includes("divisa USD")),
        true,
      );
    }

    // VAT-included Spanish receipt breakdown should NOT generate a false subtotal discrepancy
    const vatIncluded = normalizeAiTicketExtraction(
      {
        merchantName: "EL NUEVA",
        currency: "EUR",
        declaredTotal: 40.9,
        confidenceScore: 0.95,
        items: [
          {
            name: "Rabas ración",
            quantity: 1,
            unitOfMeasure: "portion",
            unitPrice: 9.0,
            lineDiscount: 0,
            totalPrice: 9.0,
          },
          {
            name: "Total resto",
            quantity: 1,
            unitOfMeasure: "unit",
            unitPrice: 31.9,
            lineDiscount: 0,
            totalPrice: 31.9,
          },
        ],
        concepts: [
          { conceptType: "tax", label: "IVA (10%)", amount: 3.72, percentage: 10 },
          { conceptType: "other", label: "Base imponible", amount: 37.18, percentage: null },
        ],
        warnings: [],
      },
      "EUR",
    );
    assert.equal(vatIncluded.ok, true);
    if (vatIncluded.ok) {
      assert.equal(vatIncluded.data.itemsSubtotalCents, 4090);
      assert.equal(vatIncluded.data.declaredTotalCents, 4090);
      assert.equal(vatIncluded.data.pricesIncludeVat, true);
      assert.equal(vatIncluded.data.subtotalDeltaCents, 0);
      assert.equal(vatIncluded.data.concepts.length, 0);
    }

    // Pre-tax Spanish receipt (Case A: items without VAT + IVA 10% surcharge)
    const preTax = normalizeAiTicketExtraction(
      {
        merchantName: "TierraAstur",
        currency: "EUR",
        declaredTotal: 221.16,
        pricesIncludeVat: false,
        vatPercentage: 10,
        confidenceScore: 0.96,
        items: [
          {
            name: "Cachopo",
            quantity: 1,
            unitOfMeasure: "unit",
            unitPrice: 201.04,
            lineDiscount: 0,
            totalPrice: 201.04,
          },
        ],
        concepts: [
          { conceptType: "other", label: "Base imponible", amount: 201.04, percentage: null },
          { conceptType: "tax", label: "IVA (10%)", amount: 20.12, percentage: 10 },
        ],
        warnings: [],
      },
      "EUR",
    );
    assert.equal(preTax.ok, true);
    if (preTax.ok) {
      assert.equal(preTax.data.pricesIncludeVat, false);
      assert.equal(preTax.data.vatPercentage, 10);
      assert.equal(preTax.data.itemsSubtotalCents, 20104);
      // Deterministic BigInt half-up: 20104 * 10% = 2010 cents (vs 2012 printed on receipt -> 2c discrepancy warning)
      assert.equal(preTax.data.concepts.length, 1);
      assert.equal(preTax.data.concepts[0]?.amountCents, 2010);
      assert.equal(preTax.data.subtotalDeltaCents, 2);
      assert.equal(
        preTax.data.warnings.some((w) => w.includes("Descuadre detectado")),
        true,
      );
    }
  });
});

describe("ticket-service & visibility / consumption / OCR persistence rules", () => {
  it("oculta borradores y ocr_processing a participantes y mantiene visibilidad para anfitrión", () => {
    const tickets = [
      makeTicketSummary({ id: "t-draft", status: "draft" }),
      makeTicketSummary({ id: "t-ocr", status: "ocr_processing" }),
      makeTicketSummary({ id: "t-active", status: "active" }),
      makeTicketSummary({ id: "t-ready", status: "ready" }),
      makeTicketSummary({ id: "t-locked", status: "locked" }),
    ];

    assert.equal(filterVisibleTicketsForParticipant(tickets, true).length, 5);
    const participantVisible = filterVisibleTicketsForParticipant(tickets, false);
    assert.deepEqual(
      participantVisible.map((t) => t.id),
      ["t-active", "t-ready", "t-locked"],
    );
  });

  it("nunca auto-publica, persiste DeepSeek OCR + deepseek-flash, bloquea duplicados y falla en length", async () => {
    let recordedProvider: string | null = null;
    let recordedModel: string | null = null;
    let recordedStatus: string | null = null;
    let recordedPayload: Record<string, unknown> | null = null;
    let recordedReplaceFlag = true;

    const okRun = await runTicketOcrService(
      { roomId: ROOM_UUID, ticketId: TICKET_UUID, replaceDraftItems: true },
      {
        getTicketForHostOcr: async () => ({
          ticketId: TICKET_UUID,
          roomId: ROOM_UUID,
          roomCurrency: "EUR",
          status: "draft",
          photoStoragePath: `rooms/${ROOM_UUID}/tickets/${TICKET_UUID}/asset.jpg`,
        }),
        downloadPhotoBytes: async () => JPEG_BYTES,
        setTicketOcrProcessing: async () => undefined,
        extractOcrText: async () => ({
          ok: true,
          provider: "deepseek",
          extractionId: "ocr-ext-ds-1",
          purpose: "rich_layout_recognition",
          pageCount: 1,
          rawText: "Agua 1 x 2.00",
          isIncomplete: false,
          incompletePages: [],
          warnings: [],
          rawPayload: { extractionId: "ocr-ext-ds-1" },
        }),
        structureOcrText: async () => ({
          ok: true,
          data: {
            aiModel: "deepseek-flash",
            merchantName: "Bar Sol",
            detectedCurrency: "EUR",
            declaredTotalCents: 200,
            pricesIncludeVat: true,
            vatPercentage: null,
            itemsSubtotalCents: 200,
            subtotalDeltaCents: 0,
            confidenceScore: 0.9,
            items: [
              {
                name: "Agua",
                quantity: 1,
                unitOfMeasure: "unit",
                unitPriceCents: 200,
                grossTotalCents: null,
                lineDiscountCents: 0,
                totalPriceCents: 200,
                promoLabel: null,
                note: null,
              },
            ],
            concepts: [],
            warnings: [],
            rawStructuredPayload: {},
          },
        }),
        recordExtraction: async (params) => {
          recordedProvider = params.ocrProvider;
          recordedModel = params.aiModel;
          recordedStatus = params.ocrStatus;
          recordedPayload = params.ocrRawPayload;
          return "db-ocr-1";
        },
      },
    );

    assert.equal(okRun.ok, true);
    assert.equal(recordedProvider, "deepseek");
    assert.equal(recordedModel, "deepseek-flash");
    assert.equal(recordedStatus, "completed");
    assert.equal(recordedPayload?.["extractionId"], "ocr-ext-ds-1");

    // Incomplete extraction (finish_reason=length) MUST NOT replace draft items or mark completed
    const incompleteRun = await runTicketOcrService(
      { roomId: ROOM_UUID, ticketId: TICKET_UUID, replaceDraftItems: true },
      {
        getTicketForHostOcr: async () => ({
          ticketId: TICKET_UUID,
          roomId: ROOM_UUID,
          roomCurrency: "EUR",
          status: "draft",
          photoStoragePath: `rooms/${ROOM_UUID}/tickets/${TICKET_UUID}/asset.jpg`,
        }),
        downloadPhotoBytes: async () => JPEG_BYTES,
        setTicketOcrProcessing: async () => undefined,
        extractOcrText: async () => ({
          ok: true,
          provider: "deepseek",
          extractionId: "ocr-ext-len",
          purpose: "rich_layout_recognition",
          pageCount: 1,
          rawText: "Línea truncada",
          isIncomplete: true,
          incompletePages: [1],
          warnings: ["Extracción OCR posiblemente incompleta (finish_reason=length)."],
          rawPayload: { extractionId: "ocr-ext-len" },
        }),
        structureOcrText: async (_text, _curr, extraWarnings) => ({
          ok: true,
          data: {
            aiModel: "deepseek-flash",
            merchantName: null,
            detectedCurrency: null,
            declaredTotalCents: null,
            pricesIncludeVat: true,
            vatPercentage: null,
            itemsSubtotalCents: 0,
            subtotalDeltaCents: null,
            confidenceScore: 0.4,
            items: [],
            concepts: [],
            warnings: [...(extraWarnings ?? [])],
            rawStructuredPayload: {},
          },
        }),
        recordExtraction: async (params) => {
          recordedStatus = params.ocrStatus;
          recordedReplaceFlag = params.replaceDraftItems;
          return "db-ocr-len";
        },
      },
    );
    assert.equal(incompleteRun.ok, false);
    assert.equal(recordedStatus, "failed");
    assert.equal(recordedReplaceFlag, false);

    // Concurrent duplicate run while ocr_processing is rejected without calling OCR again
    let extractCalled = false;
    const duplicateBlocked = await runTicketOcrService(
      { roomId: ROOM_UUID, ticketId: TICKET_UUID, replaceDraftItems: true },
      {
        getTicketForHostOcr: async () => ({
          ticketId: TICKET_UUID,
          roomId: ROOM_UUID,
          roomCurrency: "EUR",
          status: "ocr_processing",
          photoStoragePath: `rooms/${ROOM_UUID}/tickets/${TICKET_UUID}/asset.jpg`,
        }),
        downloadPhotoBytes: async () => JPEG_BYTES,
        setTicketOcrProcessing: async () => undefined,
        extractOcrText: async () => {
          extractCalled = true;
          throw new Error("Should not execute");
        },
        structureOcrText: async () => {
          throw new Error("Should not execute");
        },
        recordExtraction: async () => "never",
      },
    );
    assert.equal(duplicateBlocked.ok, false);
    assert.equal(extractCalled, false);

    // DeepSeek Flash structuring failure records failed audit row and keeps raw OCR text
    let flashFailProvider: string | null = null;
    let flashFailStatus: string | null = null;
    const flashFailure = await runTicketOcrService(
      { roomId: ROOM_UUID, ticketId: TICKET_UUID, replaceDraftItems: true },
      {
        getTicketForHostOcr: async () => ({
          ticketId: TICKET_UUID,
          roomId: ROOM_UUID,
          roomCurrency: "EUR",
          status: "draft",
          photoStoragePath: `rooms/${ROOM_UUID}/tickets/${TICKET_UUID}/asset.jpg`,
        }),
        downloadPhotoBytes: async () => JPEG_BYTES,
        setTicketOcrProcessing: async () => undefined,
        extractOcrText: async () => ({
          ok: true,
          provider: "deepseek",
          extractionId: "ocr-ext-ok",
          purpose: "rich_layout_recognition",
          pageCount: 1,
          rawText: "Texto OCR",
          isIncomplete: false,
          incompletePages: [],
          warnings: [],
          rawPayload: {},
        }),
        structureOcrText: async () => ({
          ok: false,
          reason: "provider_error",
          error: "DeepSeek Flash no disponible",
        }),
        recordExtraction: async (params) => {
          flashFailProvider = params.ocrProvider;
          flashFailStatus = params.ocrStatus;
          return "db-ocr-fail";
        },
      },
    );
    assert.equal(flashFailure.ok, false);
    assert.equal(flashFailProvider, "deepseek");
    assert.equal(flashFailStatus, "failed");
  });

  it("gestiona revisión con consumos previos, eliminación segura y consumos de registrados/invitados", async () => {
    const createNoSession = await createTicketService(
      { roomId: ROOM_UUID, title: "Cena", status: "draft", items: [] },
      { ...makeTicketDeps(), getContext: async () => null },
    );
    assert.equal(createNoSession.ok, false);

    const reviewWarning = await saveTicketReviewService(
      {
        roomId: ROOM_UUID,
        ticketId: TICKET_UUID,
        title: "Cena editada",
        items: [
          {
            name: "Pan",
            unitPriceCents: 100,
            quantity: 1,
            unitOfMeasure: "unit",
            lineDiscountCents: 0,
            totalPriceCents: 100,
          },
        ],
      },
      {
        ...makeTicketDeps(),
        repo: {
          ...makeTicketDeps().repo,
          saveTicketReviewAndItems: async () => ({
            ok: false,
            errorType: "consumptions_exist",
            consumptionsCount: 2,
            message: "Hay 2 consumo(s) asignado(s).",
          }),
        },
      },
    );
    assert.equal(reviewWarning.ok, true);
    if (reviewWarning.ok && !reviewWarning.data.ok) {
      assert.equal(reviewWarning.data.errorType, "consumptions_exist");
    }

    const delWarning = await deleteTicketService(
      { roomId: ROOM_UUID, ticketId: TICKET_UUID, confirmWithConsumptions: false },
      {
        ...makeTicketDeps(),
        repo: {
          ...makeTicketDeps().repo,
          deleteTicketSafely: async () => ({
            ok: false,
            errorType: "consumptions_exist",
            consumptionsCount: 3,
            message: "Consumos existentes",
          }),
        },
      },
    );
    assert.equal(delWarning.ok, true);
    if (delWarning.ok && !delWarning.data.ok) {
      assert.equal(delWarning.data.consumptionsCount, 3);
    }

    const overAlloc = await upsertItemConsumptionService(
      { roomId: ROOM_UUID, ticketItemId: ITEM_UUID, participantId: PART_A_UUID, quantity: 5 },
      {
        ...makeTicketDeps(),
        repo: {
          ...makeTicketDeps().repo,
          upsertItemConsumption: async () => {
            throw new RoomRepositoryError(
              "Assigned quantity (5) exceeds available item quantity (2)",
            );
          },
        },
      },
    );
    assert.equal(overAlloc.ok, false);
    if (!overAlloc.ok) {
      assert.match(overAlloc.error, /superar la cantidad disponible/);
    }

    const guestBlockedReady = await guestUpsertItemConsumptionService(
      { roomId: ROOM_UUID, ticketItemId: ITEM_UUID, quantity: 0.5 },
      {
        sessionTokenHash: "a".repeat(64),
        guestUpsert: async () => {
          throw new RoomRepositoryError("Ticket is not active for consumptions (status: ready)");
        },
      },
    );
    assert.equal(guestBlockedReady.ok, false);
    if (!guestBlockedReady.ok) {
      assert.match(guestBlockedReady.error, /no admite cambios de consumos/);
    }
  });

  it("calcula el reparto de sobrantes sin duplicar consumos explícitos usando el motor financiero", () => {
    const allocation = buildTicketItemAllocationSummary({
      item: {
        id: ITEM_UUID,
        ticketId: TICKET_UUID,
        name: "Botella vino",
        note: null,
        unitPriceCents: 1000,
        quantity: 2,
        unitOfMeasure: "unit",
        grossTotalCents: null,
        lineDiscountCents: 0,
        totalPriceCents: 2000,
        promoLabel: null,
        displayOrder: 0,
      },
      consumptions: [
        {
          id: "c1",
          ticketItemId: ITEM_UUID,
          participantId: PART_A_UUID,
          quantity: 1,
          assignmentSource: "self_assigned",
          allocationStatus: "active",
          updatedAt: "2026-12-17T10:00:00.000Z",
        },
      ],
      eligibleParticipantIds: [PART_A_UUID, PART_B_UUID],
    });

    assert.equal(allocation.assignedQuantity, 1);
    assert.equal(allocation.leftoverQuantity, 1);
    assert.equal(allocation.explicitPoolCents, 1000);
    assert.equal(allocation.leftoverPoolCents, 1000);
    assert.deepEqual(allocation.leftoverPerEligibleRangeCents, [500, 500]);
  });

  it("calcula IVA configurable (0%, 4%, 10%, 21%, personalizado), redondeo exacto y reparto proporcional", async () => {
    // 1. Prompt canonical example: 10 + 20 + 10 = 40.00 EUR, IVA 10% => 4.00 EUR, Total = 44.00 EUR
    const baseSummary = computeTicketTaxSummary({
      pricesIncludeVat: false,
      vatPercentage: 10,
      itemsSubtotalCents: 4000,
      declaredTotalCents: 4400,
    });
    assert.equal(baseSummary.vatAmountCents, 400);
    assert.equal(baseSummary.totalWithVatCents, 4400);
    assert.equal(baseSummary.declaredDiscrepancyCents, 0);

    // 2. Standard preset rates and fractional deterministic half-up rounding
    assert.equal(
      computeTicketTaxSummary({
        pricesIncludeVat: false,
        vatPercentage: 0,
        itemsSubtotalCents: 4000,
      }).vatAmountCents,
      0,
    );
    assert.equal(
      computeTicketTaxSummary({
        pricesIncludeVat: false,
        vatPercentage: 4,
        itemsSubtotalCents: 4000,
      }).vatAmountCents,
      160,
    );
    assert.equal(
      computeTicketTaxSummary({
        pricesIncludeVat: false,
        vatPercentage: 21,
        itemsSubtotalCents: 1005, // 10.05 * 21% = 211.05 -> 211 cents
      }).vatAmountCents,
      211,
    );
    assert.equal(
      computeTicketTaxSummary({
        pricesIncludeVat: false,
        vatPercentage: 7.5, // Custom rate: 1000 * 7.5% = 75 cents; 333 * 7.5% = 24.975 -> 25 cents
        itemsSubtotalCents: 1000,
      }).vatAmountCents,
      75,
    );
    assert.equal(
      computeTicketTaxSummary({
        pricesIncludeVat: false,
        vatPercentage: 7.5,
        itemsSubtotalCents: 333,
      }).vatAmountCents,
      25,
    );

    assert.throws(() => normalizeVatPercentage(-1), /between 0 and 100/);
    assert.throws(() => normalizeVatPercentage(105), /between 0 and 100/);
    assert.throws(() => normalizeVatPercentage(Number.NaN), /finite/);

    // 3. Switching between VAT modes preserves non-tax concepts and strips/rebuilds IVA cleanly
    const mergedWithVat = mergeVatConceptIntoConcepts({
      existingConcepts: [
        {
          id: "c-disc",
          conceptType: "discount",
          label: "Cupón",
          inputMode: "fixed_amount",
          percentageValue: null,
          amountCents: 200,
          distributionMethod: "proportional",
        },
        {
          id: "c-old-tax",
          conceptType: "tax",
          label: "IVA (21%)",
          inputMode: "percentage",
          percentageValue: 21,
          amountCents: 840,
          distributionMethod: "proportional",
        },
      ],
      pricesIncludeVat: false,
      vatPercentage: 10,
      itemsSubtotalCents: 4000,
    });
    assert.equal(mergedWithVat.length, 2);
    assert.equal(mergedWithVat[0]?.conceptType, "tax");
    assert.equal(mergedWithVat[0]?.amountCents, 400);
    assert.equal(mergedWithVat[1]?.conceptType, "discount");

    const mergedIncluded = mergeVatConceptIntoConcepts({
      existingConcepts: [
        {
          id: "c-tax",
          conceptType: "tax",
          label: "IVA (10%)",
          inputMode: "percentage",
          percentageValue: 10,
          amountCents: 400,
          distributionMethod: "proportional",
        },
        {
          id: "c-tip",
          conceptType: "tip",
          label: "Propina",
          inputMode: "fixed_amount",
          percentageValue: null,
          amountCents: 300,
          distributionMethod: "equal",
        },
      ],
      pricesIncludeVat: true,
      vatPercentage: 10,
      itemsSubtotalCents: 4000,
    });
    assert.equal(mergedIncluded.length, 1);
    assert.equal(mergedIncluded[0]?.conceptType, "tip");

    // 4. Server service recomputes percentage concept amountCents even if client sent tampered amountCents
    let capturedCreateConcepts: Array<{ amountCents: number }> = [];
    const createTamperRecomputed = await createTicketService(
      {
        roomId: ROOM_UUID,
        title: "Ticket con IVA",
        status: "draft",
        pricesIncludeVat: false,
        items: [
          {
            name: "Producto A",
            unitPriceCents: 1000,
            quantity: 1,
            unitOfMeasure: "unit",
            lineDiscountCents: 0,
            totalPriceCents: 1000,
          },
          {
            name: "Producto B",
            unitPriceCents: 2000,
            quantity: 1,
            unitOfMeasure: "unit",
            lineDiscountCents: 0,
            totalPriceCents: 2000,
          },
        ],
        concepts: [
          {
            ...buildVatTaxConceptDraft(21, 3000),
            amountCents: 1, // Tampered amount from client
          },
        ],
      },
      {
        ...makeTicketDeps(),
        repo: {
          ...makeTicketDeps().repo,
          createTicket: async (input) => {
            capturedCreateConcepts = input.concepts;
            return TICKET_UUID;
          },
        },
      },
    );
    assert.equal(createTamperRecomputed.ok, true);
    assert.equal(capturedCreateConcepts[0]?.amountCents, 630);

    // Rejects adding percentage VAT when pricesIncludeVat = true
    const invalidIncludedTax = await createTicketService(
      {
        roomId: ROOM_UUID,
        title: "Invalido",
        status: "draft",
        pricesIncludeVat: true,
        items: [],
        concepts: [buildVatTaxConceptDraft(10, 1000)],
      },
      makeTicketDeps(),
    );
    assert.equal(invalidIncludedTax.ok, false);

    // Recomputes percentage VAT on product modification inside saveTicketReviewService
    let capturedReviewConcepts: Array<{ amountCents: number }> = [];
    const reviewRecomputed = await saveTicketReviewService(
      {
        roomId: ROOM_UUID,
        ticketId: TICKET_UUID,
        title: "Ticket editado",
        pricesIncludeVat: false,
        items: [
          {
            name: "Plato",
            unitPriceCents: 5000,
            quantity: 1,
            unitOfMeasure: "unit",
            lineDiscountCents: 0,
            totalPriceCents: 5000,
          },
        ],
        concepts: [
          {
            conceptType: "tax",
            label: "IVA (10%)",
            inputMode: "percentage",
            percentageValue: 10,
            amountCents: 0, // Stale client amount
            distributionMethod: "proportional",
          },
        ],
      },
      {
        ...makeTicketDeps(),
        repo: {
          ...makeTicketDeps().repo,
          saveTicketReviewAndItems: async (input) => {
            capturedReviewConcepts = input.concepts ?? [];
            return { ok: true, status: "active", deletedConsumptionsCount: 0 };
          },
        },
      },
    );
    assert.equal(reviewRecomputed.ok, true);
    assert.equal(capturedReviewConcepts?.[0]?.amountCents, 500);

    // 5. Proportional participant VAT distribution with Hamilton cent conservation (10 EUR + 20 EUR + 10 EUR + 10% IVA)
    const PART_C_UUID = "66666666-6666-4666-8666-666666666666";
    const summaryTicket = makeTicketSummary({
      pricesIncludeVat: false,
      itemsSubtotalCents: 4000,
      declaredTotalCents: 4400,
      eligibleParticipantIds: [PART_A_UUID, PART_B_UUID, PART_C_UUID],
      concepts: [
        {
          id: "tax-concept-1",
          conceptType: "tax",
          label: "IVA (10%)",
          inputMode: "percentage",
          percentageValue: 10,
          amountCents: 400,
          distributionMethod: "proportional",
        },
      ],
      items: [
        {
          id: "i1",
          ticketId: TICKET_UUID,
          name: "Producto A",
          note: null,
          unitPriceCents: 1000,
          quantity: 1,
          unitOfMeasure: "unit",
          grossTotalCents: null,
          lineDiscountCents: 0,
          totalPriceCents: 1000,
          promoLabel: null,
          displayOrder: 0,
          consumptions: [
            {
              id: "c1",
              ticketItemId: "i1",
              participantId: PART_A_UUID,
              quantity: 1,
              assignmentSource: "self_assigned",
              allocationStatus: "active",
              updatedAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          allocation: buildTicketItemAllocationSummary({
            item: {
              id: "i1",
              ticketId: TICKET_UUID,
              name: "Producto A",
              note: null,
              unitPriceCents: 1000,
              quantity: 1,
              unitOfMeasure: "unit",
              grossTotalCents: null,
              lineDiscountCents: 0,
              totalPriceCents: 1000,
              promoLabel: null,
              displayOrder: 0,
            },
            consumptions: [
              {
                id: "c1",
                ticketItemId: "i1",
                participantId: PART_A_UUID,
                quantity: 1,
                assignmentSource: "self_assigned",
                allocationStatus: "active",
                updatedAt: "2026-12-17T10:00:00.000Z",
              },
            ],
            eligibleParticipantIds: [PART_A_UUID, PART_B_UUID, PART_C_UUID],
          }),
        },
        {
          id: "i2",
          ticketId: TICKET_UUID,
          name: "Producto B",
          note: null,
          unitPriceCents: 2000,
          quantity: 1,
          unitOfMeasure: "unit",
          grossTotalCents: null,
          lineDiscountCents: 0,
          totalPriceCents: 2000,
          promoLabel: null,
          displayOrder: 1,
          consumptions: [
            {
              id: "c2",
              ticketItemId: "i2",
              participantId: PART_B_UUID,
              quantity: 1,
              assignmentSource: "self_assigned",
              allocationStatus: "active",
              updatedAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          allocation: buildTicketItemAllocationSummary({
            item: {
              id: "i2",
              ticketId: TICKET_UUID,
              name: "Producto B",
              note: null,
              unitPriceCents: 2000,
              quantity: 1,
              unitOfMeasure: "unit",
              grossTotalCents: null,
              lineDiscountCents: 0,
              totalPriceCents: 2000,
              promoLabel: null,
              displayOrder: 1,
            },
            consumptions: [
              {
                id: "c2",
                ticketItemId: "i2",
                participantId: PART_B_UUID,
                quantity: 1,
                assignmentSource: "self_assigned",
                allocationStatus: "active",
                updatedAt: "2026-12-17T10:00:00.000Z",
              },
            ],
            eligibleParticipantIds: [PART_A_UUID, PART_B_UUID, PART_C_UUID],
          }),
        },
        {
          id: "i3",
          ticketId: TICKET_UUID,
          name: "Producto C",
          note: null,
          unitPriceCents: 1000,
          quantity: 1,
          unitOfMeasure: "unit",
          grossTotalCents: null,
          lineDiscountCents: 0,
          totalPriceCents: 1000,
          promoLabel: null,
          displayOrder: 2,
          consumptions: [
            {
              id: "c3",
              ticketItemId: "i3",
              participantId: PART_A_UUID,
              quantity: 1,
              assignmentSource: "self_assigned",
              allocationStatus: "active",
              updatedAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          allocation: buildTicketItemAllocationSummary({
            item: {
              id: "i3",
              ticketId: TICKET_UUID,
              name: "Producto C",
              note: null,
              unitPriceCents: 1000,
              quantity: 1,
              unitOfMeasure: "unit",
              grossTotalCents: null,
              lineDiscountCents: 0,
              totalPriceCents: 1000,
              promoLabel: null,
              displayOrder: 2,
            },
            consumptions: [
              {
                id: "c3",
                ticketItemId: "i3",
                participantId: PART_A_UUID,
                quantity: 1,
                assignmentSource: "self_assigned",
                allocationStatus: "active",
                updatedAt: "2026-12-17T10:00:00.000Z",
              },
            ],
            eligibleParticipantIds: [PART_A_UUID, PART_B_UUID, PART_C_UUID],
          }),
        },
      ],
    });

    const extracted = extractTicketTaxSummary(summaryTicket);
    assert.equal(extracted.pricesIncludeVat, false);
    assert.equal(extracted.vatPercentage, 10);
    assert.equal(extracted.vatAmountCents, 400);
    assert.equal(extracted.totalWithVatCents, 4400);

    const breakdown = calculateTicketParticipantTaxBreakdown({
      roomId: ROOM_UUID,
      ticket: summaryTicket,
      activeParticipantIds: [PART_A_UUID, PART_B_UUID, PART_C_UUID],
    });
    // Participant A consumed 2000 -> 200 VAT -> 2200 total; Participant B consumed 2000 -> 200 VAT -> 2200 total; Participant C consumed 0 -> 0 VAT
    assert.equal(breakdown.shares[PART_A_UUID]?.vatShareCents, 200);
    assert.equal(breakdown.shares[PART_A_UUID]?.totalDueCents, 2200);
    assert.equal(breakdown.shares[PART_B_UUID]?.vatShareCents, 200);
    assert.equal(breakdown.shares[PART_B_UUID]?.totalDueCents, 2200);
    assert.equal(breakdown.shares[PART_C_UUID], undefined);
    const totalDueSum = Object.values(breakdown.shares).reduce(
      (s, row) => s + row.totalDueCents,
      0,
    );
    assert.equal(totalDueSum, 4400);
  });
});
