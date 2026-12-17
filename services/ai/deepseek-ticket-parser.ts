import "server-only";

import { z } from "zod";
import { computePercentageAmountCents } from "@/features/balances/services/amount-calculator";
import { getServerEnv } from "@/lib/env";

const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";
const DEFAULT_CHAT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 800;

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 503, 504]);

const aiExtractedItemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  quantity: z.number().finite().positive().max(100_000),
  unitOfMeasure: z.string().trim().min(1).max(24).optional().default("unit"),
  unitPrice: z.number().finite().nonnegative(),
  lineDiscount: z.number().finite().nonnegative().optional().default(0),
  totalPrice: z.number().finite().nonnegative(),
  promoLabel: z.string().trim().max(60).nullish(),
  note: z.string().trim().max(300).nullish(),
});

const aiExtractedConceptSchema = z.object({
  conceptType: z.enum(["tax", "discount", "tip", "other"]),
  label: z.string().trim().min(1).max(120),
  amount: z.number().finite().nonnegative(),
  percentage: z.number().finite().min(0).max(100).nullish(),
});

const aiTicketExtractionRawSchema = z.object({
  merchantName: z.string().trim().max(120).nullish(),
  currency: z.string().trim().length(3).toUpperCase().nullish(),
  declaredTotal: z.number().finite().nonnegative().nullish(),
  pricesIncludeVat: z.boolean().nullish(),
  vatPercentage: z.number().finite().min(0).max(100).nullish(),
  confidenceScore: z.number().finite().min(0).max(1).nullish().default(0.75),
  items: z.array(aiExtractedItemSchema).default([]),
  concepts: z.array(aiExtractedConceptSchema).default([]),
  warnings: z.array(z.string().trim().max(240)).default([]),
});

const deepseekChatUsageSchema = z.object({
  prompt_tokens: z.number().int().nonnegative().optional(),
  completion_tokens: z.number().int().nonnegative().optional(),
  total_tokens: z.number().int().nonnegative().optional(),
  prompt_cache_hit_tokens: z.number().int().nonnegative().optional(),
  prompt_cache_miss_tokens: z.number().int().nonnegative().optional(),
});

const deepseekChatResponseSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullish(),
        }),
      }),
    )
    .min(1),
  usage: deepseekChatUsageSchema.optional(),
});

export interface NormalizedExtractedItem {
  name: string;
  quantity: number;
  unitOfMeasure: string;
  unitPriceCents: number;
  grossTotalCents: number | null;
  lineDiscountCents: number;
  totalPriceCents: number;
  promoLabel: string | null;
  note: string | null;
}

export interface NormalizedExtractedConcept {
  conceptType: "tax" | "discount" | "tip" | "other";
  label: string;
  inputMode: "fixed_amount" | "percentage";
  percentageValue: number | null;
  amountCents: number;
  distributionMethod: "proportional";
}

export interface DeepSeekChatUsageMetrics {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  promptCacheHitTokens?: number;
  promptCacheMissTokens?: number;
}

export interface StructuredTicketExtraction {
  aiModel: string;
  merchantName: string | null;
  detectedCurrency: string | null;
  declaredTotalCents: number | null;
  pricesIncludeVat: boolean;
  vatPercentage: number | null;
  itemsSubtotalCents: number;
  subtotalDeltaCents: number | null;
  confidenceScore: number;
  items: NormalizedExtractedItem[];
  concepts: NormalizedExtractedConcept[];
  warnings: string[];
  usage?: DeepSeekChatUsageMetrics;
  rawStructuredPayload: Record<string, unknown>;
}

export type DeepSeekStructureResult =
  | {
      ok: true;
      data: StructuredTicketExtraction;
    }
  | {
      ok: false;
      reason:
        | "not_configured"
        | "auth_error"
        | "rate_limited"
        | "timeout"
        | "invalid_ai_output"
        | "provider_error"
        | "network_error";
      error: string;
      rawStructuredPayload?: Record<string, unknown> | null;
    };

export interface DeepSeekParseOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  extraWarnings?: readonly string[];
  fetchImpl?: typeof fetch;
}

export function resolveDeepSeekChatEndpoint(baseUrl?: string): string {
  const normalized = (baseUrl ?? DEFAULT_DEEPSEEK_BASE_URL).trim().replace(/\/+$/, "");
  return `${normalized}/chat/completions`;
}

export function decimalToIntegerCents(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function normalizeQuantityFourDecimals(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  const scaled = Math.round(value * 10_000);
  if (scaled <= 0 || !Number.isSafeInteger(scaled)) {
    return null;
  }
  return scaled / 10_000;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError" || error.name === "TimeoutError";
}

/**
 * Validates and deterministically reconciles DeepSeek Flash output without trusting AI math.
 */
export function normalizeAiTicketExtraction(
  rawJson: unknown,
  roomCurrency: string,
  aiModel = DEFAULT_DEEPSEEK_MODEL,
  extraWarnings: readonly string[] = [],
): { ok: true; data: StructuredTicketExtraction } | { ok: false; error: string } {
  const parsed = aiTicketExtractionRawSchema.safeParse(rawJson);
  if (!parsed.success) {
    return {
      ok: false,
      error: "La respuesta estructurada de DeepSeek Flash no cumple el esquema esperado.",
    };
  }

  const raw = parsed.data;
  const warnings = [...extraWarnings, ...raw.warnings];
  const normalizedItems: NormalizedExtractedItem[] = [];

  for (const item of raw.items) {
    const qty = normalizeQuantityFourDecimals(item.quantity);
    const unitPriceCents = decimalToIntegerCents(item.unitPrice);
    const lineDiscountCents = decimalToIntegerCents(item.lineDiscount);
    const totalPriceCents = decimalToIntegerCents(item.totalPrice);

    if (
      qty === null ||
      unitPriceCents === null ||
      lineDiscountCents === null ||
      totalPriceCents === null
    ) {
      warnings.push(`Línea omitida o revisable por valores no numéricos: "${item.name}".`);
      continue;
    }

    const grossTotalCents = lineDiscountCents > 0 ? totalPriceCents + lineDiscountCents : null;
    const expectedFromUnit = Math.round(unitPriceCents * qty) - lineDiscountCents;
    if (Math.abs(expectedFromUnit - totalPriceCents) > 2 && !item.promoLabel) {
      warnings.push(
        `Revisa el importe de "${item.name}": cantidad × precio unitario difiere del total de línea.`,
      );
    }

    normalizedItems.push({
      name: item.name,
      quantity: qty,
      unitOfMeasure: item.unitOfMeasure || "unit",
      unitPriceCents,
      grossTotalCents,
      lineDiscountCents,
      totalPriceCents,
      promoLabel: item.promoLabel ?? null,
      note: item.note ?? null,
    });
  }

  const normalizedConcepts: NormalizedExtractedConcept[] = [];
  for (const concept of raw.concepts) {
    const amountCents = decimalToIntegerCents(concept.amount);
    if (amountCents === null) {
      continue;
    }
    const pct =
      concept.percentage !== undefined && concept.percentage !== null
        ? Math.round(concept.percentage * 10_000) / 10_000
        : null;
    normalizedConcepts.push({
      conceptType: concept.conceptType,
      label: concept.label,
      inputMode: pct !== null ? "percentage" : "fixed_amount",
      percentageValue: pct,
      amountCents,
      distributionMethod: "proportional",
    });
  }

  const declaredTotalCents =
    raw.declaredTotal !== undefined && raw.declaredTotal !== null
      ? decimalToIntegerCents(raw.declaredTotal)
      : null;

  const itemsSubtotalCents = normalizedItems.reduce((acc, item) => acc + item.totalPriceCents, 0);
  const rawVatPct =
    raw.vatPercentage !== undefined && raw.vatPercentage !== null
      ? Math.round(raw.vatPercentage * 10_000) / 10_000
      : null;

  // Exclude informational tax base rows (e.g. "Base imponible") before classifying VAT inclusion.
  let effectiveConcepts = normalizedConcepts.filter(
    (concept) => !/\b(base\s*imponible|subtotal\s*sin\s*iva)\b/i.test(concept.label),
  );

  const hasTaxConcept = effectiveConcepts.some((concept) => concept.conceptType === "tax");
  const itemsMatchDeclaredTotal =
    declaredTotalCents !== null && itemsSubtotalCents === declaredTotalCents;

  // Case B: Item totals already equal the printed total -> VAT is included, never duplicate tax.
  // Case A: Item prices exclude VAT and VAT is added afterward -> preserve net prices + VAT concept.
  let pricesIncludeVat: boolean;
  if (itemsMatchDeclaredTotal) {
    pricesIncludeVat = true;
  } else if (raw.pricesIncludeVat === false) {
    pricesIncludeVat = false;
  } else if (
    raw.pricesIncludeVat == null &&
    hasTaxConcept &&
    declaredTotalCents !== null &&
    itemsSubtotalCents < declaredTotalCents
  ) {
    pricesIncludeVat = false;
  } else if (
    raw.pricesIncludeVat === true &&
    hasTaxConcept &&
    declaredTotalCents !== null &&
    itemsSubtotalCents < declaredTotalCents
  ) {
    const taxAddedSum = effectiveConcepts
      .filter((concept) => concept.conceptType === "tax")
      .reduce((acc, concept) => acc + concept.amountCents, 0);
    const diffWithoutTax = Math.abs(declaredTotalCents - itemsSubtotalCents);
    const diffWithTax = Math.abs(declaredTotalCents - (itemsSubtotalCents + taxAddedSum));
    pricesIncludeVat = diffWithoutTax <= diffWithTax;
  } else {
    pricesIncludeVat = true;
  }

  let vatPercentage: number | null = rawVatPct;

  if (pricesIncludeVat) {
    effectiveConcepts = effectiveConcepts.filter((concept) => concept.conceptType !== "tax");
  } else {
    const existingTaxIndex = effectiveConcepts.findIndex(
      (concept) => concept.conceptType === "tax",
    );

    if (existingTaxIndex === -1 && rawVatPct !== null) {
      effectiveConcepts.push({
        conceptType: "tax",
        label: `IVA (${rawVatPct}%)`,
        inputMode: "percentage",
        percentageValue: rawVatPct,
        amountCents: computePercentageAmountCents(itemsSubtotalCents, rawVatPct),
        distributionMethod: "proportional",
      });
    } else if (existingTaxIndex >= 0) {
      const existingTax = effectiveConcepts[existingTaxIndex];
      if (existingTax) {
        const resolvedPct = existingTax.percentageValue ?? rawVatPct;
        if (resolvedPct !== null) {
          vatPercentage = resolvedPct;
          effectiveConcepts[existingTaxIndex] = {
            ...existingTax,
            inputMode: "percentage",
            percentageValue: resolvedPct,
            amountCents: computePercentageAmountCents(itemsSubtotalCents, resolvedPct),
          };
        }
      }
    }
  }

  const netConceptsDeltaCents = effectiveConcepts.reduce(
    (acc, concept) =>
      concept.conceptType === "discount" ? acc - concept.amountCents : acc + concept.amountCents,
    0,
  );
  const subtotalDeltaCents =
    declaredTotalCents !== null
      ? declaredTotalCents - (itemsSubtotalCents + netConceptsDeltaCents)
      : null;

  if (subtotalDeltaCents !== null && subtotalDeltaCents !== 0) {
    warnings.push(
      `Descuadre detectado de ${(subtotalDeltaCents / 100).toFixed(2)} ${roomCurrency} entre las líneas extraídas y el total impreso.`,
    );
  }

  if (raw.currency && raw.currency !== roomCurrency) {
    warnings.push(
      `El ticket detectó divisa ${raw.currency}, pero la sala opera en ${roomCurrency}. Verifica los importes antes de publicar.`,
    );
  }

  const deduplicatedWarnings = Array.from(new Set(warnings));

  const rawStructuredPayload: Record<string, unknown> =
    typeof rawJson === "object" && rawJson !== null && !Array.isArray(rawJson)
      ? (rawJson as Record<string, unknown>)
      : { raw: rawJson };

  return {
    ok: true,
    data: {
      aiModel,
      merchantName: raw.merchantName ?? null,
      detectedCurrency: raw.currency ?? null,
      declaredTotalCents,
      pricesIncludeVat,
      vatPercentage,
      itemsSubtotalCents,
      subtotalDeltaCents,
      confidenceScore: raw.confidenceScore ?? 0.75,
      items: normalizedItems,
      concepts: effectiveConcepts,
      warnings: deduplicatedWarnings,
      rawStructuredPayload,
    },
  };
}

/**
 * Structures consolidated DeepSeek OCR text into validated product lines using `deepseek-flash`.
 * Never receives images directly.
 */
export async function structureReceiptTextWithDeepSeek(
  ocrText: string,
  roomCurrency: string,
  options: DeepSeekParseOptions = {},
): Promise<DeepSeekStructureResult> {
  const env = getServerEnv();
  const apiKey = (options.apiKey ?? env.DEEPSEEK_API_KEY ?? "").trim();
  const endpoint = resolveDeepSeekChatEndpoint(options.baseUrl ?? env.DEEPSEEK_BASE_URL);
  const model = (options.model ?? DEFAULT_DEEPSEEK_MODEL).trim();
  const timeoutMs = options.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
  const maxRetries = Math.max(0, Math.min(options.maxRetries ?? DEFAULT_MAX_RETRIES, 2));
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!apiKey) {
    return {
      ok: false,
      reason: "not_configured",
      error:
        "Falta configurar DEEPSEEK_API_KEY en el servidor (.env.local) para estructurar con DeepSeek Flash.",
    };
  }

  const systemPrompt = [
    "Eres un extractor estructurado de tickets de compra para TicketShare.",
    "Recibes texto reconocido por DeepSeek OCR y devuelves EXCLUSIVAMENTE JSON válido sin markdown ni texto adicional.",
    "Schema JSON exacto:",
    "{",
    '  "merchantName": string | null,',
    '  "currency": string | null (código ISO 4217 de 3 letras si aparece, p.ej. "EUR", "USD"),',
    '  "declaredTotal": number | null (importe total impreso en unidades decimales, p.ej. 24.50),',
    '  "pricesIncludeVat": boolean | null (false si los precios de línea son SIN IVA y el IVA se suma al final; true si los precios de línea ya incluyen IVA),',
    '  "vatPercentage": number | null (porcentaje de IVA si aparece en el ticket, p.ej. 0, 4, 10, 21),',
    '  "confidenceScore": number (0 a 1),',
    '  "items": [{',
    '    "name": string,',
    '    "quantity": number (> 0, hasta 4 decimales),',
    '    "unitOfMeasure": "unit" | "kg" | "g" | "l" | "portion",',
    '    "unitPrice": number (>= 0),',
    '    "lineDiscount": number (>= 0),',
    '    "totalPrice": number (>= 0, importe neto de la línea),',
    '    "promoLabel": string | null,',
    '    "note": string | null',
    "  }],",
    '  "concepts": [{',
    '    "conceptType": "tax" | "discount" | "tip" | "other",',
    '    "label": string,',
    '    "amount": number (>= 0),',
    '    "percentage": number | null',
    "  }],",
    '  "warnings": string[]',
    "}",
    "REGLAS ESTRICTAS:",
    "- Nunca inventes productos, precios, cantidades ni impuestos que no figuren en el texto OCR.",
    "- Nunca conviertas texto ilegible o truncado en importes aparentemente válidos.",
    "- Caso A (precios SIN IVA): si los importes de cada producto no incluyen IVA y al pie figura una base imponible más un IVA añadido para llegar a declaredTotal, conserva los precios netos en items, pon pricesIncludeVat=false, vatPercentage con el % indicado, e incluye ese IVA en concepts con conceptType='tax' y percentage.",
    "- Caso B (precios CON IVA incluido): si la suma de las líneas ya coincide con declaredTotal y el desglose fiscal (Base imponible + IVA) es solo informativo, conserva los precios en items, pon pricesIncludeVat=true y NO añadas ese IVA en concepts para no duplicarlo.",
    "- Nunca incluyas 'Base imponible' ni 'Subtotal sin IVA' como conceptos adicionales.",
    "- Si falta un precio, una cantidad es dudosa o un fragmento es ilegible, deja constancia explícita en warnings.",
  ].join("\n");

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: `Moneda de la sala: ${roomCurrency}\n\nTexto OCR del ticket:\n${ocrText}`,
            },
          ],
        }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        if (RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < maxRetries) {
          await sleep(retryDelayMs);
          continue;
        }
        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            reason: "auth_error",
            error:
              "Error de autenticación al estructurar con DeepSeek Flash. Revisa DEEPSEEK_API_KEY.",
          };
        }
        if (response.status === 429) {
          return {
            ok: false,
            reason: "rate_limited",
            error: "Límite de peticiones alcanzado en DeepSeek Flash (429). Inténtalo más tarde.",
          };
        }
        if (response.status === 408 || response.status === 504) {
          return {
            ok: false,
            reason: "timeout",
            error: `Tiempo de espera agotado en DeepSeek Flash (${response.status}).`,
          };
        }
        return {
          ok: false,
          reason: "provider_error",
          error: `DeepSeek Flash respondió con HTTP ${response.status}. Inténtalo de nuevo.`,
        };
      }

      let rawApiPayload: unknown;
      try {
        rawApiPayload = await response.json();
      } catch {
        return {
          ok: false,
          reason: "invalid_ai_output",
          error: "DeepSeek Flash devolvió una respuesta JSON inválida.",
        };
      }

      const apiParsed = deepseekChatResponseSchema.safeParse(rawApiPayload);
      const contentText = apiParsed.success
        ? (apiParsed.data.choices[0]?.message.content ?? "")
        : "";
      if (!contentText) {
        return {
          ok: false,
          reason: "invalid_ai_output",
          error: "DeepSeek Flash devolvió una respuesta vacía o no válida.",
        };
      }

      let decodedJson: unknown;
      try {
        decodedJson = JSON.parse(contentText);
      } catch {
        return {
          ok: false,
          reason: "invalid_ai_output",
          error: "La respuesta de DeepSeek Flash no es un JSON válido.",
        };
      }

      const normalized = normalizeAiTicketExtraction(
        decodedJson,
        roomCurrency,
        apiParsed.success && apiParsed.data.model ? apiParsed.data.model : model,
        options.extraWarnings ?? [],
      );
      if (!normalized.ok) {
        return {
          ok: false,
          reason: "invalid_ai_output",
          error: normalized.error,
          rawStructuredPayload:
            typeof decodedJson === "object" && decodedJson !== null
              ? (decodedJson as Record<string, unknown>)
              : null,
        };
      }

      const usage = apiParsed.success ? apiParsed.data.usage : undefined;
      return {
        ok: true,
        data: {
          ...normalized.data,
          usage: usage
            ? {
                promptTokens: usage.prompt_tokens,
                completionTokens: usage.completion_tokens,
                totalTokens: usage.total_tokens,
                promptCacheHitTokens: usage.prompt_cache_hit_tokens,
                promptCacheMissTokens: usage.prompt_cache_miss_tokens,
              }
            : undefined,
        },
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
          error: "Tiempo de espera agotado al estructurar con DeepSeek Flash.",
        };
      }
      return {
        ok: false,
        reason: "network_error",
        error: "Error de conexión al consultar DeepSeek Flash.",
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    reason: "provider_error",
    error: "No se pudo completar la estructuración con DeepSeek Flash.",
  };
}
