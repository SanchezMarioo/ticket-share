"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, FilePlus2, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createTicketAction, runTicketOcrAction } from "@/features/tickets/actions/ticket.actions";
import {
  createEmptyEditableRow,
  decimalTextToCents,
  TicketEditableItems,
  type EditableTicketLineRow,
} from "@/features/tickets/components/ticket-editable-items";
import {
  parseVatPercentageInput,
  TicketTaxSelector,
} from "@/features/tickets/components/ticket-tax-selector";
import { MAX_TICKET_PHOTO_BYTES } from "@/features/tickets/services/ticket-photo-validation";
import {
  buildVatTaxConceptDraft,
  type VatRateSelection,
} from "@/features/tickets/services/ticket-tax";
import { cn } from "@/lib/utils";

interface CreateTicketDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  currency: string;
  onCreatedForReview?: (ticketId: string) => void;
}

type CreationMode = "manual" | "photo_ocr";

export function CreateTicketDialog({
  open,
  onOpenChange,
  roomId,
  currency,
  onCreatedForReview,
}: CreateTicketDialogProps) {
  const router = useRouter();
  const [mode, setMode] = useState<CreationMode>("manual");
  const [title, setTitle] = useState("");
  const [declaredTotalText, setDeclaredTotalText] = useState("");
  const [publishImmediately, setPublishImmediately] = useState(false);
  const [rows, setRows] = useState<EditableTicketLineRow[]>(() => [createEmptyEditableRow()]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [runOcrOnUpload, setRunOcrOnUpload] = useState(true);
  const [pricesIncludeVat, setPricesIncludeVat] = useState(true);
  const [vatRateSelection, setVatRateSelection] = useState<VatRateSelection>("10");
  const [customVatText, setCustomVatText] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function resetForm() {
    setMode("manual");
    setTitle("");
    setDeclaredTotalText("");
    setPublishImmediately(false);
    setRows([createEmptyEditableRow()]);
    setSelectedFile(null);
    setRunOcrOnUpload(true);
    setPricesIncludeVat(true);
    setVatRateSelection("10");
    setCustomVatText("");
    setErrorMessage(null);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    setErrorMessage(null);
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (file.size <= 0 || file.size > MAX_TICKET_PHOTO_BYTES) {
      setErrorMessage("El archivo debe pesar más de 0 bytes y como máximo 15 MiB.");
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage("Introduce un nombre para el ticket.");
      return;
    }

    let declaredTotalCents: number | null = null;
    if (declaredTotalText.trim().length > 0) {
      declaredTotalCents = decimalTextToCents(declaredTotalText);
      if (declaredTotalCents === null) {
        setErrorMessage("El total impreso indicado no es válido.");
        return;
      }
    }

    if (mode === "photo_ocr" && !selectedFile) {
      setErrorMessage("Selecciona una fotografía o PDF del ticket para esta modalidad.");
      return;
    }

    const parsedItems: Array<{
      name: string;
      note: string | null;
      unitPriceCents: number;
      quantity: number;
      unitOfMeasure: string;
      grossTotalCents: number | null;
      lineDiscountCents: number;
      totalPriceCents: number;
      promoLabel: string | null;
    }> = [];

    if (mode === "manual") {
      for (const row of rows) {
        const name = row.name.trim();
        const qty = Number(row.quantityText.replace(",", "."));
        const unitPriceCents = decimalTextToCents(row.unitPriceText);
        const lineDiscountCents = decimalTextToCents(row.lineDiscountText);
        const totalPriceCents = decimalTextToCents(row.totalPriceText);

        if (!name || !Number.isFinite(qty) || qty <= 0 || totalPriceCents === null) {
          setErrorMessage(
            "Revisa todos los productos: nombre, cantidad > 0 e importe neto válido.",
          );
          return;
        }
        if (unitPriceCents === null || lineDiscountCents === null) {
          setErrorMessage("El precio unitario o descuento de alguna línea no es válido.");
          return;
        }

        const grossTotalCents = lineDiscountCents > 0 ? totalPriceCents + lineDiscountCents : null;
        parsedItems.push({
          name,
          note: row.note.trim() || null,
          unitPriceCents,
          quantity: Math.round(qty * 10_000) / 10_000,
          unitOfMeasure: row.unitOfMeasure || "unit",
          grossTotalCents,
          lineDiscountCents,
          totalPriceCents,
          promoLabel: row.promoLabel.trim() || null,
        });
      }

      if (publishImmediately && parsedItems.length === 0) {
        setErrorMessage("Añade al menos un producto para publicar el ticket directamente.");
        return;
      }
    }

    let vatConcepts: ReturnType<typeof buildVatTaxConceptDraft>[] = [];
    if (!pricesIncludeVat) {
      const vatPct = parseVatPercentageInput(vatRateSelection, customVatText);
      if (vatPct === null) {
        setErrorMessage("Introduce un porcentaje de IVA válido entre 0 % y 100 %.");
        return;
      }
      const itemsSubtotalForVat =
        mode === "manual" ? parsedItems.reduce((sum, item) => sum + item.totalPriceCents, 0) : 0;
      vatConcepts = [buildVatTaxConceptDraft(vatPct, itemsSubtotalForVat)];
    }

    setIsSubmitting(true);
    try {
      // Photo + OCR tickets ALWAYS start as 'draft' so human review happens before publication
      const targetStatus = mode === "manual" && publishImmediately ? "active" : "draft";

      const createRes = await createTicketAction({
        roomId,
        title: trimmedTitle,
        declaredTotalCents,
        pricesIncludeVat,
        status: targetStatus,
        items: mode === "manual" ? parsedItems : [],
        concepts: vatConcepts,
      });

      if (!createRes.ok) {
        setErrorMessage(createRes.error);
        return;
      }

      const ticketId = createRes.data.ticketId;

      if (selectedFile) {
        const formData = new FormData();
        formData.append("file", selectedFile);

        const uploadResponse = await fetch(`/api/rooms/${roomId}/tickets/${ticketId}/photo`, {
          method: "POST",
          body: formData,
        });

        const uploadPayload = (await uploadResponse.json()) as {
          ok: boolean;
          error?: string;
        };

        if (!uploadResponse.ok || !uploadPayload.ok) {
          toast.error(
            uploadPayload.error ??
              "Ticket borrador creado, pero no pudimos subir el archivo adjunto.",
          );
          router.refresh();
          onOpenChange(false);
          onCreatedForReview?.(ticketId);
          return;
        }

        if (mode === "photo_ocr" && runOcrOnUpload) {
          const ocrRes = await runTicketOcrAction({
            roomId,
            ticketId,
            replaceDraftItems: true,
          });
          if (!ocrRes.ok) {
            toast.error(
              `${ocrRes.error} El ticket queda guardado en borrador con su foto para revisión manual.`,
            );
          } else {
            toast.success(
              `OCR completado: ${ocrRes.data.extractedItemsCount} producto(s) propuestos para tu revisión.`,
            );
          }
          router.refresh();
          resetForm();
          onOpenChange(false);
          onCreatedForReview?.(ticketId);
          return;
        }
      }

      toast.success(
        targetStatus === "active"
          ? "Ticket creado y publicado para los participantes"
          : "Ticket guardado en borrador para revisión",
      );
      router.refresh();
      resetForm();
      onOpenChange(false);
      if (targetStatus === "draft") {
        onCreatedForReview?.(ticketId);
      }
    } catch {
      setErrorMessage("Error de red al crear el ticket.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const manualSubtotalCents = rows.reduce(
    (sum, row) => sum + (decimalTextToCents(row.totalPriceText) ?? 0),
    0,
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) resetForm();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nuevo ticket de la sala</DialogTitle>
          <DialogDescription>
            Crea un ticket manualmente o sube su fotografía/PDF para analizarlo con OCR y revisarlo
            antes de publicarlo.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <Alert variant="destructive">
              <AlertTitle>No se pudo guardar el ticket</AlertTitle>
              <AlertDescription className="text-xs">{errorMessage}</AlertDescription>
            </Alert>
          )}

          {/* Mode selector */}
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setMode("manual")}
              className={cn(
                "flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all",
                mode === "manual"
                  ? "border-primary bg-primary-subtle/35 ring-primary/25 ring-2"
                  : "border-border bg-secondary/20 hover:border-border-strong",
              )}
            >
              <FilePlus2 className="text-primary mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-foreground text-xs font-semibold">A. Ticket manual</div>
                <div className="text-muted-foreground mt-0.5 text-[11px]">
                  Introduce líneas manualmente (foto opcional).
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setMode("photo_ocr")}
              className={cn(
                "flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all",
                mode === "photo_ocr"
                  ? "border-primary bg-primary-subtle/35 ring-primary/25 ring-2"
                  : "border-border bg-secondary/20 hover:border-border-strong",
              )}
            >
              <Camera className="text-primary mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-foreground text-xs font-semibold">
                  B. Fotografía / PDF + OCR
                </div>
                <div className="text-muted-foreground mt-0.5 text-[11px]">
                  Guarda en borrador, extrae con DeepSeek OCR + Flash y revisa antes de publicar.
                </div>
              </div>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="space-y-1 sm:col-span-8">
              <label
                htmlFor="create-ticket-title"
                className="text-foreground block text-xs font-semibold"
              >
                Nombre del ticket *
              </label>
              <Input
                id="create-ticket-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Compra supermercado viernes"
                maxLength={120}
                disabled={isSubmitting}
                autoFocus
              />
            </div>

            <div className="space-y-1 sm:col-span-4">
              <label
                htmlFor="create-ticket-total"
                className="text-foreground block text-xs font-semibold"
              >
                Total impreso ({currency})
              </label>
              <Input
                id="create-ticket-total"
                type="number"
                min="0"
                step="0.01"
                value={declaredTotalText}
                onChange={(e) => setDeclaredTotalText(e.target.value)}
                placeholder="Opcional"
                disabled={isSubmitting}
                className="font-mono"
              />
            </div>
          </div>

          {/* Photo upload block (required in photo_ocr, optional in manual) */}
          <div className="border-border bg-secondary/25 space-y-2.5 rounded-xl border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="create-ticket-file" className="text-foreground text-xs font-semibold">
                {mode === "photo_ocr"
                  ? "Fotografía o PDF del ticket *"
                  : "Fotografía o PDF adjunto (opcional)"}
              </label>
              <span className="text-muted-foreground font-mono text-[11px]">
                JPG, PNG, WebP o PDF · máx. 15 MiB
              </span>
            </div>

            <Input
              id="create-ticket-file"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={handleFileChange}
              disabled={isSubmitting}
              className="cursor-pointer text-xs"
            />

            {selectedFile && (
              <p className="text-muted-foreground font-mono text-[11px]">
                Seleccionado: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
              </p>
            )}

            {mode === "photo_ocr" && (
              <label className="text-foreground flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={runOcrOnUpload}
                  onChange={(e) => setRunOcrOnUpload(e.target.checked)}
                  disabled={isSubmitting}
                  className="accent-primary size-3.5"
                />
                <span>
                  Ejecutar DeepSeek OCR + DeepSeek Flash automáticamente y abrir revisión humana
                  (nunca publica automáticamente)
                </span>
              </label>
            )}
          </div>

          {mode === "manual" && (
            <>
              <TicketEditableItems
                currency={currency}
                rows={rows}
                disabled={isSubmitting}
                onChange={setRows}
              />

              <TicketTaxSelector
                idPrefix="create-ticket-manual"
                currency={currency}
                pricesIncludeVat={pricesIncludeVat}
                rateSelection={vatRateSelection}
                customRateText={customVatText}
                itemsSubtotalCents={manualSubtotalCents}
                declaredTotalCents={
                  declaredTotalText.trim().length > 0 ? decimalTextToCents(declaredTotalText) : null
                }
                disabled={isSubmitting}
                showTotalsPreview={true}
                onPricesIncludeVatChange={setPricesIncludeVat}
                onRateSelectionChange={setVatRateSelection}
                onCustomRateTextChange={setCustomVatText}
              />

              <label className="text-foreground flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={publishImmediately}
                  onChange={(e) => setPublishImmediately(e.target.checked)}
                  disabled={isSubmitting}
                  className="accent-primary size-3.5"
                />
                <span>
                  Publicar inmediatamente para que los participantes puedan marcar consumos
                </span>
              </label>
            </>
          )}

          {mode === "photo_ocr" && (
            <TicketTaxSelector
              idPrefix="create-ticket-ocr"
              currency={currency}
              pricesIncludeVat={pricesIncludeVat}
              rateSelection={vatRateSelection}
              customRateText={customVatText}
              itemsSubtotalCents={0}
              declaredTotalCents={
                declaredTotalText.trim().length > 0 ? decimalTextToCents(declaredTotalText) : null
              }
              disabled={isSubmitting}
              showTotalsPreview={false}
              onPricesIncludeVatChange={setPricesIncludeVat}
              onRateSelectionChange={setVatRateSelection}
              onCustomRateTextChange={setCustomVatText}
            />
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Procesando...</span>
                </>
              ) : mode === "photo_ocr" ? (
                <>
                  <Sparkles className="size-4" aria-hidden="true" />
                  <span>Subir y preparar revisión</span>
                </>
              ) : publishImmediately ? (
                <span>Crear y publicar ticket</span>
              ) : (
                <span>Guardar borrador</span>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
