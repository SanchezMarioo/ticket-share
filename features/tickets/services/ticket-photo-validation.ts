export const MAX_TICKET_PHOTO_BYTES = 15 * 1024 * 1024; // 15 MiB (matches SQL constraint)

export const ALLOWED_TICKET_PHOTO_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export type AllowedTicketPhotoMime = (typeof ALLOWED_TICKET_PHOTO_MIMES)[number];

export interface ValidatedTicketPhotoFile {
  mimeType: AllowedTicketPhotoMime;
  extension: "jpg" | "png" | "webp" | "pdf";
  sizeBytes: number;
}

const MIME_TO_EXTENSION: Record<AllowedTicketPhotoMime, ValidatedTicketPhotoFile["extension"]> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const ALLOWED_EXTENSIONS_BY_MIME: Record<AllowedTicketPhotoMime, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
};

/**
 * Inspects file magic bytes instead of trusting browser-reported MIME type or filename extension.
 */
export function detectTicketFileMimeFromBytes(bytes: Uint8Array): AllowedTicketPhotoMime | null {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // PDF: "%PDF-"
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return "application/pdf";
  }

  return null;
}

export function validateTicketPhotoBuffer(params: {
  bytes: Uint8Array;
  reportedMimeType?: string | null;
  fileName?: string | null;
}): { ok: true; file: ValidatedTicketPhotoFile } | { ok: false; error: string } {
  const { bytes, reportedMimeType, fileName } = params;

  if (bytes.byteLength <= 0) {
    return { ok: false, error: "El archivo está vacío." };
  }

  if (bytes.byteLength > MAX_TICKET_PHOTO_BYTES) {
    return { ok: false, error: "El archivo supera el tamaño máximo permitido (15 MiB)." };
  }

  const realMime = detectTicketFileMimeFromBytes(bytes);
  if (!realMime) {
    return {
      ok: false,
      error: "Formato de archivo no permitido. Usa JPG, PNG, WebP o PDF auténticos.",
    };
  }

  const normalizedReportedMime =
    reportedMimeType?.trim().toLowerCase() === "image/jpg"
      ? "image/jpeg"
      : reportedMimeType?.trim().toLowerCase();

  if (
    normalizedReportedMime &&
    normalizedReportedMime.length > 0 &&
    normalizedReportedMime !== realMime
  ) {
    return {
      ok: false,
      error: "El tipo MIME declarado no coincide con el contenido real del archivo.",
    };
  }

  if (fileName && fileName.includes(".")) {
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    const allowedExts = ALLOWED_EXTENSIONS_BY_MIME[realMime];
    if (ext && !allowedExts.includes(ext)) {
      return {
        ok: false,
        error: "La extensión del archivo no corresponde con su formato real.",
      };
    }
  }

  return {
    ok: true,
    file: {
      mimeType: realMime,
      extension: MIME_TO_EXTENSION[realMime],
      sizeBytes: bytes.byteLength,
    },
  };
}

export function buildTicketPhotoStoragePath(params: {
  roomId: string;
  ticketId: string;
  assetUuid: string;
  extension: ValidatedTicketPhotoFile["extension"];
}): string {
  return `rooms/${params.roomId}/tickets/${params.ticketId}/${params.assetUuid}.${params.extension}`;
}
