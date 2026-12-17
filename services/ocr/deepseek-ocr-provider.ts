import "server-only";

import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import type {
  DeepSeekOcrPurpose,
  OcrErrorReason,
  OcrExtractionResult,
  OcrImageInput,
  OcrProviderAdapter,
} from "@/services/ocr/types";

const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEFAULT_OCR_PURPOSE: DeepSeekOcrPurpose = "rich_layout_recognition";
const MAX_DEEPSEEK_OCR_BYTES = 100 * 1024 * 1024; // Official DeepSeek OCR API limit: 100 MiB
const MAX_DEEPSEEK_OCR_PAGES = 1000; // Official DeepSeek OCR API limit: 1,000 pages
const DEFAULT_OCR_TIMEOUT_MS = 120_000; // Within DeepSeek 120s upload / 180s total limit
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 800;

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 503, 504]);

const deepSeekOcrPageSchema = z.object({
  index: z.number().int().nonnegative(),
  text: z.string(),
  finish_reason: z.string().min(1),
});

const deepSeekOcrUsageSchema = z.object({
  input_tokens: z.number().int().nonnegative().optional(),
  output_tokens: z.number().int().nonnegative().optional(),
  total_tokens: z.number().int().nonnegative().optional(),
});

const deepSeekOcrResponseSchema = z.object({
  id: z.string().min(1).optional(),
  object: z.string().optional(),
  created: z.number().optional(),
  purpose: z.string().optional(),
  page_count: z.number().int().nonnegative(),
  pages: z.array(deepSeekOcrPageSchema),
  usage: deepSeekOcrUsageSchema.optional(),
});

export interface DeepSeekOcrOptions {
  apiKey?: string;
  baseUrl?: string;
  purpose?: DeepSeekOcrPurpose;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Resolves the official DeepSeek OCR endpoint (`POST https://api.deepseek.com/v1/tools/ocr`),
 * normalizing trailing slashes and optional `/v1` suffix on `DEEPSEEK_BASE_URL` so chat
 * configuration never produces malformed paths like `/v1/v1/tools/ocr`.
 */
export function resolveDeepSeekOcrEndpoint(baseUrl?: string): string {
  const raw = (baseUrl ?? DEFAULT_DEEPSEEK_BASE_URL).trim().replace(/\/+$/, "");
  const originBase = raw.endsWith("/v1") ? raw.slice(0, -3) : raw;
  return `${originBase}/v1/tools/ocr`;
}

function mapHttpError(status: number): { reason: OcrErrorReason; message: string } {
  switch (status) {
    case 400:
      return {
        reason: "invalid_file",
        message: "DeepSeek OCR rechazó la solicitud (400): archivo o parámetros no válidos.",
      };
    case 401:
    case 403:
      return {
        reason: "auth_error",
        message: "Error de autenticación con DeepSeek OCR. Verifica DEEPSEEK_API_KEY.",
      };
    case 408:
      return {
        reason: "timeout",
        message: "La subida del archivo a DeepSeek OCR superó el tiempo límite (408).",
      };
    case 413:
      return {
        reason: "payload_too_large",
        message: "El archivo supera el límite máximo admitido por DeepSeek OCR (413).",
      };
    case 429:
      return {
        reason: "rate_limited",
        message:
          "Demasiadas peticiones seguidas a DeepSeek OCR (429). Inténtalo de nuevo en unos segundos.",
      };
    case 500:
      return {
        reason: "provider_error",
        message: "Error interno temporal de DeepSeek OCR (500). Inténtalo más tarde.",
      };
    case 503:
      return {
        reason: "provider_error",
        message: "Servicio de DeepSeek OCR temporalmente saturado o no disponible (503).",
      };
    case 504:
      return {
        reason: "timeout",
        message: "DeepSeek OCR agotó el tiempo de espera al procesar el archivo (504).",
      };
    default:
      return {
        reason: "provider_error",
        message: `DeepSeek OCR respondió con HTTP ${status}. Inténtalo de nuevo más tarde.`,
      };
  }
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError" || error.name === "TimeoutError";
}

export async function extractTextWithDeepSeekOcr(
  input: OcrImageInput,
  options: DeepSeekOcrOptions = {},
): Promise<OcrExtractionResult> {
  const env = getServerEnv();
  const apiKey = (options.apiKey ?? env.DEEPSEEK_API_KEY ?? "").trim();
  const endpoint = resolveDeepSeekOcrEndpoint(options.baseUrl ?? env.DEEPSEEK_BASE_URL);
  const purpose = input.purpose ?? options.purpose ?? DEFAULT_OCR_PURPOSE;
  const timeoutMs = options.timeoutMs ?? DEFAULT_OCR_TIMEOUT_MS;
  const maxRetries = Math.max(0, Math.min(options.maxRetries ?? DEFAULT_MAX_RETRIES, 2));
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!apiKey) {
    return {
      ok: false,
      reason: "not_configured",
      error:
        "Falta configurar DEEPSEEK_API_KEY en el servidor (.env.local) para ejecutar DeepSeek OCR.",
    };
  }

  if (input.bytes.byteLength <= 0) {
    return {
      ok: false,
      reason: "invalid_file",
      error: "El archivo del ticket está vacío.",
    };
  }

  if (input.bytes.byteLength > MAX_DEEPSEEK_OCR_BYTES) {
    return {
      ok: false,
      reason: "payload_too_large",
      error: "El archivo supera el límite máximo oficial de 100 MiB para DeepSeek OCR.",
    };
  }

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const form = new FormData();
      const copy = new Uint8Array(input.bytes.byteLength);
      copy.set(input.bytes);
      const fileBlob = new Blob([copy], { type: input.mimeType });
      form.append("file", fileBlob, `ticket.${input.extension}`);
      form.append("purpose", purpose);

      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: form,
        signal: controller.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        if (RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < maxRetries) {
          await sleep(retryDelayMs);
          continue;
        }
        const mapped = mapHttpError(response.status);
        return {
          ok: false,
          reason: mapped.reason,
          error: mapped.message,
        };
      }

      let rawJson: unknown;
      try {
        rawJson = await response.json();
      } catch {
        return {
          ok: false,
          reason: "invalid_response",
          error: "DeepSeek OCR devolvió una respuesta JSON malformada.",
        };
      }

      const parsed = deepSeekOcrResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        return {
          ok: false,
          reason: "invalid_response",
          error: "La respuesta de DeepSeek OCR no cumple el esquema oficial esperado.",
        };
      }

      const payload = parsed.data;
      if (payload.page_count > MAX_DEEPSEEK_OCR_PAGES) {
        return {
          ok: false,
          reason: "payload_too_large",
          error: "El documento supera el límite oficial de 1.000 páginas de DeepSeek OCR.",
        };
      }

      const orderedPages = [...payload.pages].sort((a, b) => a.index - b.index);
      const incompletePages = orderedPages
        .filter((page) => page.finish_reason === "length")
        .map((page) => page.index + 1);

      const warnings: string[] = [];
      if (incompletePages.length > 0) {
        warnings.push(
          `Extracción OCR posiblemente incompleta en la(s) página(s) ${incompletePages.join(", ")} (finish_reason=length). Revisa todo el ticket manualmente.`,
        );
      }

      const combinedText = orderedPages
        .map((page) => page.text.trim())
        .filter((text) => text.length > 0)
        .join("\n\n")
        .trim();

      const rawPayloadRecord: Record<string, unknown> = {
        extractionId: payload.id ?? null,
        purpose: payload.purpose ?? purpose,
        pageCount: payload.page_count,
        incompletePages,
        pages: orderedPages.map((page) => ({
          index: page.index,
          finishReason: page.finish_reason,
          textLength: page.text.length,
        })),
        usage: payload.usage ?? null,
      };

      if (combinedText.length === 0) {
        return {
          ok: false,
          reason: "empty_text",
          error:
            "DeepSeek OCR no pudo extraer texto legible de este archivo. Comprueba la nitidez o introduce los productos manualmente.",
          rawPayload: rawPayloadRecord,
        };
      }

      return {
        ok: true,
        provider: "deepseek",
        extractionId: payload.id ?? null,
        purpose:
          payload.purpose === "text_recognition" ? "text_recognition" : "rich_layout_recognition",
        pageCount: payload.page_count,
        rawText: combinedText,
        isIncomplete: incompletePages.length > 0,
        incompletePages,
        warnings,
        usage: payload.usage
          ? {
              inputTokens: payload.usage.input_tokens,
              outputTokens: payload.usage.output_tokens,
              totalTokens: payload.usage.total_tokens,
            }
          : undefined,
        rawPayload: rawPayloadRecord,
      };
    } catch (error) {
      if (attempt < maxRetries) {
        await sleep(retryDelayMs);
        continue;
      }

      if (isAbortOrTimeoutError(error)) {
        return {
          ok: false,
          reason: "timeout",
          error: "Tiempo de espera agotado al consultar DeepSeek OCR. Inténtalo de nuevo.",
        };
      }

      return {
        ok: false,
        reason: "network_error",
        error: "No pudimos conectar con DeepSeek OCR para analizar el ticket.",
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    reason: "provider_error",
    error: "No se pudo completar la lectura con DeepSeek OCR tras el reintento permitido.",
  };
}

export function createDeepSeekOcrAdapter(options: DeepSeekOcrOptions = {}): OcrProviderAdapter {
  return {
    providerId: "deepseek",
    extractText: (input) => extractTextWithDeepSeekOcr(input, options),
  };
}
