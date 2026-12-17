"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  runTicketOcrAction,
  saveTicketReviewAction,
} from "@/features/tickets/actions/ticket.actions";
import {
  centsToDecimalText,
  decimalTextToCents,
  TicketEditableItems,
  type EditableTicketLineRow,
} from "@/features/tickets/components/ticket-editable-items";
import {
  parseVatPercentageInput,
  TicketTaxSelector,
} from "@/features/tickets/components/ticket-tax-selector";
import {
  extractTicketTaxSummary,
  formatVatPercentage,
  mergeVatConceptIntoConcepts,
  resolveVatRateSelection,
  type VatRateSelection,
} from "@/features/tickets/services/ticket-tax";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

interface TicketReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  currency: string;
  ticket: TicketDetailSummary;
}

function buildRowsFromTicket(ticket: TicketDetailSummary): EditableTicketLineRow[] {
  return ticket.items.map((item) => ({
    localKey: item.id,
    id: item.id,
    name: item.name,
    quantityText: String(item.quantity),
    unitOfMeasure: item.unitOfMeasure,
    unitPriceText: centsToDecimalText(item.unitPriceCents),
    lineDiscountText: centsToDecimalText(item.lineDiscountCents),
    totalPriceText: centsToDecimalText(item.totalPriceCents),
    promoLabel: item.promoLabel ?? "",
    note: item.note ?? "",
    assignedConsumptionsQty: item.allocation.assignedQuantity,
  }));
}

function getInitialTaxUiState(ticket: TicketDetailSummary): {
  pricesIncludeVat: boolean;
  rateSelection: VatRateSelection;
  customRateText: string;
} {
  const taxSummary = extractTicketTaxSummary(ticket);
  if (taxSummary.pricesIncludeVat) {
    return {
      pricesIncludeVat: true,
      rateSelection: "10",
      customRateText: "",
    };
  }
  if (taxSummary.vatPercentage !== null) {
    const sel = resolveVatRateSelection(taxSummary.vatPercentage);
    return {
      pricesIncludeVat: false,
      rateSelection: sel,
      customRateText: sel === "custom" ? formatVatPercentage(taxSummary.vatPercentage) : "",
    };
  }
  return {
    pricesIncludeVat: false,
    rateSelection: "custom",
    customRateText: "",
  };
}

export function TicketReviewDialog({
  open,
  onOpenChange,
  roomId,
  currency,
  ticket,
}: TicketReviewDialogProps) {
  const router = useRouter();
  const initialTax = getInitialTaxUiState(ticket);
  const [title, setTitle] = useState(ticket.title);
  const [merchantName, setMerchantName] = useState(ticket.merchantName ?? "");
  const [declaredTotalText, setDeclaredTotalText] = useState(
    ticket.declaredTotalCents !== null ? centsToDecimalText(ticket.declaredTotalCents) : "",
  );
  const [pricesIncludeVat, setPricesIncludeVat] = useState(initialTax.pricesIncludeVat);
  const [vatRateSelection, setVatRateSelection] = useState<VatRateSelection>(
    initialTax.rateSelection,
  );
  const [customVatText, setCustomVatText] = useState(initialTax.customRateText);
  const [rows, setRows] = useState<EditableTicketLineRow[]>(() => buildRowsFromTicket(ticket));
  const [pendingConsumptionsConfirmCount, setPendingConsumptionsConfirmCount] = useState<
    number | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [syncedTicketKey, setSyncedTicketKey] = useState(`${ticket.id}:${ticket.updatedAt}`);

  const currentTicketKey = `${ticket.id}:${ticket.updatedAt}`;
  if (syncedTicketKey !== currentTicketKey) {
    const nextTax = getInitialTaxUiState(ticket);
    setSyncedTicketKey(currentTicketKey);
    setTitle(ticket.title);
    setMerchantName(ticket.merchantName ?? "");
    setDeclaredTotalText(
      ticket.declaredTotalCents !== null ? centsToDecimalText(ticket.declaredTotalCents) : "",
    );
    setPricesIncludeVat(nextTax.pricesIncludeVat);
    setVatRateSelection(nextTax.rateSelection);
    setCustomVatText(nextTax.customRateText);
    setRows(buildRowsFromTicket(ticket));
    setPendingConsumptionsConfirmCount(null);
    setErrorMessage(null);
  }

  const isDraft = ticket.status === "draft";
  const canEdit = ticket.status !== "ocr_processing" && ticket.status !== "locked";

  async function handleReRunOcr() {
    if (isRunningOcr || isSubmitting) return;
    setErrorMessage(null);
    setIsRunningOcr(true);
    try {
      const result = await runTicketOcrAction({
        roomId,
        ticketId: ticket.id,
        replaceDraftItems: rows.length === 0,
      });
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      toast.success(
        `OCR completado (${result.data.extractedItemsCount} línea(s) detectadas). Revisa antes de publicar.`,
      );
      router.refresh();
    } catch {
      setErrorMessage("Error de red al ejecutar el análisis OCR.");
    } finally {
      setIsRunningOcr(false);
    }
  }

  async function handleSave(publish: boolean, forceDeleteConsumptions = false) {
    if (isSubmitting || !canEdit) return;
    setErrorMessage(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage("El nombre del ticket es obligatorio.");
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

    const parsedItems: Array<{
      id?: string | null;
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

    for (const row of rows) {
      const name = row.name.trim();
      const qty = Number(row.quantityText.replace(",", "."));
      const unitPriceCents = decimalTextToCents(row.unitPriceText);
      const lineDiscountCents = decimalTextToCents(row.lineDiscountText);
      const totalPriceCents = decimalTextToCents(row.totalPriceText);

      if (!name || !Number.isFinite(qty) || qty <= 0 || totalPriceCents === null) {
        setErrorMessage("Revisa todos los productos: nombre, cantidad > 0 e importe neto válido.");
        return;
      }
      if (unitPriceCents === null || lineDiscountCents === null) {
        setErrorMessage("El precio unitario o descuento de alguna línea no es válido.");
        return;
      }

      const grossTotalCents = lineDiscountCents > 0 ? totalPriceCents + lineDiscountCents : null;
      parsedItems.push({
        id: row.id ?? null,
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

    if ((publish || !isDraft) && parsedItems.length === 0) {
      setErrorMessage("Un ticket publicado debe tener al menos un producto.");
      return;
    }

    const editedItemsSubtotalCents = parsedItems.reduce(
      (sum, item) => sum + item.totalPriceCents,
      0,
    );
    const existingTaxSummary = extractTicketTaxSummary(ticket);
    let nextConceptsPayload: ReturnType<typeof mergeVatConceptIntoConcepts> | undefined;

    if (pricesIncludeVat) {
      nextConceptsPayload = mergeVatConceptIntoConcepts({
        existingConcepts: ticket.concepts,
        pricesIncludeVat: true,
        vatPercentage: 0,
        itemsSubtotalCents: editedItemsSubtotalCents,
      });
    } else {
      const parsedPct = parseVatPercentageInput(vatRateSelection, customVatText);
      if (parsedPct !== null) {
        nextConceptsPayload = mergeVatConceptIntoConcepts({
          existingConcepts: ticket.concepts,
          pricesIncludeVat: false,
          vatPercentage: parsedPct,
          itemsSubtotalCents: editedItemsSubtotalCents,
        });
      } else if (
        existingTaxSummary.hasFixedTaxFallback &&
        vatRateSelection === "custom" &&
        customVatText.trim() === ""
      ) {
        nextConceptsPayload = undefined;
      } else {
        setErrorMessage("Introduce un porcentaje de IVA válido entre 0 % y 100 %.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const result = await saveTicketReviewAction({
        roomId,
        ticketId: ticket.id,
        title: trimmedTitle,
        merchantName: merchantName.trim() || null,
        declaredTotalCents,
        pricesIncludeVat,
        items: parsedItems,
        concepts: nextConceptsPayload,
        publish,
        forceDeleteConsumptions,
        changeSummary: publish
          ? "Revisión manual y publicación del ticket"
          : "Actualización manual de ticket y productos",
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      if (!result.data.ok) {
        if (result.data.errorType === "consumptions_exist") {
          setPendingConsumptionsConfirmCount(result.data.consumptionsCount ?? 1);
          setErrorMessage(result.data.message);
          return;
        }
        setErrorMessage(result.data.message);
        return;
      }

      setPendingConsumptionsConfirmCount(null);
      toast.success(
        publish && isDraft
          ? "Ticket revisado y publicado correctamente"
          : "Cambios guardados en el ticket",
      );
      router.refresh();
      onOpenChange(false);
    } catch {
      setErrorMessage("Error de red al guardar la revisión.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const calculatedSubtotalCents = rows.reduce(
    (sum, row) => sum + (decimalTextToCents(row.totalPriceText) ?? 0),
    0,
  );
  const parsedDeclaredCents =
    declaredTotalText.trim().length > 0 ? decimalTextToCents(declaredTotalText) : null;
  const loadedTaxSummary = extractTicketTaxSummary(ticket);
  const otherConcepts = ticket.concepts.filter((concept) => concept.conceptType !== "tax");
  const fixedTaxConceptsCents = ticket.concepts
    .filter((concept) => concept.conceptType === "tax" && concept.inputMode === "fixed_amount")
    .reduce((acc, concept) => acc + concept.amountCents, 0);

  const latestOcr = ticket.latestOcrExtraction;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Revisión y productos del ticket</DialogTitle>
          <DialogDescription>
            Verifica y corrige nombres, cantidades y precios. Los resultados de OCR nunca se
            publican automáticamente sin tu confirmación.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {errorMessage && (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" aria-hidden="true" />
              <AlertTitle>Revisión requerida</AlertTitle>
              <AlertDescription className="space-y-2 text-xs">
                <p>{errorMessage}</p>
                {pendingConsumptionsConfirmCount !== null && (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isSubmitting}
                    onClick={() => void handleSave(false, true)}
                  >
                    Confirmar eliminación y liberar {pendingConsumptionsConfirmCount} consumo(s)
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}

          {/* Distinct AI/OCR audit box (strictly separated from manual fields) */}
          {(ticket.hasPhoto || latestOcr) && (
            <div className="border-border bg-secondary/35 space-y-2.5 rounded-xl border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Sparkles className="text-primary size-4" aria-hidden="true" />
                  <span className="text-foreground text-xs font-semibold">
                    Lectura OCR / IA (solo anfitrión)
                  </span>
                  {latestOcr && (
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {latestOcr.ocrProvider} · {latestOcr.aiModel ?? "sin modelo IA"}
                      {latestOcr.pageCount !== null ? ` · ${latestOcr.pageCount} pág.` : ""}
                      {latestOcr.confidenceScore !== null
                        ? ` · ${(latestOcr.confidenceScore * 100).toFixed(0)}%`
                        : ""}
                    </Badge>
                  )}
                  {latestOcr?.isIncomplete && (
                    <Badge variant="destructive" className="font-mono text-[11px]">
                      Extracción incompleta (length)
                    </Badge>
                  )}
                </div>

                {ticket.hasPhoto && canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isRunningOcr || isSubmitting}
                    onClick={handleReRunOcr}
                    className="h-7 gap-1.5 text-xs"
                  >
                    {isRunningOcr ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="size-3.5" aria-hidden="true" />
                    )}
                    <span>Analizar con DeepSeek OCR</span>
                  </Button>
                )}
              </div>

              {latestOcr?.errorMessage && (
                <p className="text-destructive text-xs">{latestOcr.errorMessage}</p>
              )}

              {latestOcr && latestOcr.warnings.length > 0 && (
                <ul className="text-amber-700 list-disc space-y-0.5 pl-4 text-xs dark:text-amber-300">
                  {latestOcr.warnings.map((warning, i) => (
                    <li key={i}>{warning}</li>
                  ))}
                </ul>
              )}

              {latestOcr?.rawTextPreview && (
                <details className="text-xs">
                  <summary className="text-muted-foreground cursor-pointer font-medium">
                    Ver fragmento de texto OCR extraído
                  </summary>
                  <pre className="border-border bg-background/80 text-muted-foreground mt-1.5 max-h-36 overflow-auto rounded-lg border p-2 font-mono text-[11px] whitespace-pre-wrap">
                    {latestOcr.rawTextPreview}
                  </pre>
                </details>
              )}
            </div>
          )}

          {/* Editable manual ticket header */}
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="space-y-1 sm:col-span-5">
              <label
                htmlFor="review-ticket-title"
                className="text-foreground block text-xs font-semibold"
              >
                Nombre del ticket *
              </label>
              <Input
                id="review-ticket-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                disabled={isSubmitting || !canEdit}
              />
            </div>

            <div className="space-y-1 sm:col-span-4">
              <label
                htmlFor="review-ticket-merchant"
                className="text-foreground block text-xs font-semibold"
              >
                Comercio (opcional)
              </label>
              <Input
                id="review-ticket-merchant"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                maxLength={120}
                disabled={isSubmitting || !canEdit}
              />
            </div>

            <div className="space-y-1 sm:col-span-3">
              <label
                htmlFor="review-ticket-total"
                className="text-foreground block text-xs font-semibold"
              >
                Total impreso ({currency})
              </label>
              <Input
                id="review-ticket-total"
                type="number"
                min="0"
                step="0.01"
                value={declaredTotalText}
                onChange={(e) => setDeclaredTotalText(e.target.value)}
                disabled={isSubmitting || !canEdit}
                className="font-mono"
              />
            </div>
          </div>

          <TicketEditableItems
            currency={currency}
            rows={rows}
            disabled={isSubmitting || !canEdit}
            onChange={setRows}
          />

          {/* Configurable VAT + live calculation preview */}
          <TicketTaxSelector
            idPrefix={`review-${ticket.id}`}
            currency={currency}
            pricesIncludeVat={pricesIncludeVat}
            rateSelection={vatRateSelection}
            customRateText={customVatText}
            itemsSubtotalCents={calculatedSubtotalCents}
            declaredTotalCents={parsedDeclaredCents}
            otherConcepts={otherConcepts}
            hasFixedTaxFallback={loadedTaxSummary.hasFixedTaxFallback}
            fixedTaxFallbackCents={fixedTaxConceptsCents}
            disabled={isSubmitting || !canEdit}
            showTotalsPreview={true}
            onPricesIncludeVatChange={setPricesIncludeVat}
            onRateSelectionChange={setVatRateSelection}
            onCustomRateTextChange={setCustomVatText}
          />

          {/* Revision audit history */}
          {ticket.revisions.length > 0 && (
            <details className="border-border rounded-xl border p-3 text-xs">
              <summary className="text-foreground cursor-pointer font-semibold">
                Historial de revisiones ({ticket.revisions.length})
              </summary>
              <ul className="text-muted-foreground mt-2 space-y-1">
                {ticket.revisions.map((rev) => (
                  <li
                    key={rev.id}
                    className="flex flex-wrap justify-between gap-2 font-mono text-[11px]"
                  >
                    <span>{rev.changeSummary}</span>
                    <span>
                      {new Date(rev.createdAt).toLocaleString("es-ES", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cerrar
            </Button>

            {canEdit && (
              <Button
                type="button"
                variant={isDraft ? "outline" : "default"}
                disabled={isSubmitting}
                onClick={() => void handleSave(false, false)}
                className="gap-1.5"
              >
                {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                <span>{isDraft ? "Guardar borrador" : "Guardar cambios"}</span>
              </Button>
            )}

            {isDraft && canEdit && (
              <Button
                type="button"
                disabled={isSubmitting || rows.length === 0}
                onClick={() => void handleSave(true, false)}
                className="gap-1.5"
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <span>Publicar ticket</span>
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
