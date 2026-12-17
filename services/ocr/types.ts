export type DeepSeekOcrPurpose = "rich_layout_recognition" | "text_recognition";

export type OcrErrorReason =
  | "not_configured"
  | "auth_error"
  | "invalid_file"
  | "payload_too_large"
  | "rate_limited"
  | "timeout"
  | "empty_text"
  | "invalid_response"
  | "provider_error"
  | "network_error";

export interface OcrUsageMetrics {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export type OcrExtractionResult =
  | {
      ok: true;
      provider: "deepseek";
      extractionId: string | null;
      purpose: DeepSeekOcrPurpose;
      pageCount: number;
      rawText: string;
      isIncomplete: boolean;
      incompletePages: number[];
      warnings: string[];
      usage?: OcrUsageMetrics;
      rawPayload: Record<string, unknown>;
    }
  | {
      ok: false;
      reason: OcrErrorReason;
      error: string;
      rawPayload?: Record<string, unknown> | null;
    };

export interface OcrImageInput {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  extension: "jpg" | "png" | "webp" | "pdf";
  purpose?: DeepSeekOcrPurpose;
}

export interface OcrProviderAdapter {
  readonly providerId: "deepseek";
  extractText: (input: OcrImageInput) => Promise<OcrExtractionResult>;
}
