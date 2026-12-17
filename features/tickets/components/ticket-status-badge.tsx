import { Badge } from "@/components/ui/badge";
import type { OcrStatus, TicketStatus } from "@/features/tickets/types/ticket-domain";

const TICKET_STATUS_META: Record<
  TicketStatus,
  { label: string; variant: "default" | "secondary" | "outline" | "destructive" }
> = {
  draft: { label: "Borrador privado", variant: "secondary" },
  ocr_processing: { label: "Analizando OCR...", variant: "outline" },
  active: { label: "Publicado · Consumos abiertos", variant: "default" },
  ready: { label: "Listo · Consumos cerrados", variant: "secondary" },
  locked: { label: "Bloqueado", variant: "outline" },
};

const OCR_STATUS_META: Record<
  OcrStatus,
  { label: string; variant: "default" | "secondary" | "outline" | "destructive" }
> = {
  none: { label: "Sin OCR", variant: "outline" },
  pending: { label: "OCR pendiente", variant: "outline" },
  completed: { label: "OCR extraído", variant: "secondary" },
  failed: { label: "OCR con incidencias", variant: "destructive" },
};

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const meta = TICKET_STATUS_META[status];
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function TicketOcrBadge({ status }: { status: OcrStatus }) {
  if (status === "none") {
    return null;
  }
  const meta = OCR_STATUS_META[status];
  return (
    <Badge variant={meta.variant} className="font-mono text-[11px]">
      {meta.label}
    </Badge>
  );
}
