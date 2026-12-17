"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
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
import { upsertAdditionalConceptAction } from "@/features/balances/actions/additional-concept.actions";
import { allocateCentsEqually } from "@/features/balances/services/cent-allocation";
import { previewDraftConceptDistribution } from "@/features/balances/services/concept-preview";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import type {
  ConceptDistributionMethod,
  ConceptInputMode,
  ConceptType,
} from "@/features/balances/types/financial";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import {
  centsToDecimalText,
  decimalTextToCents,
} from "@/features/tickets/components/ticket-editable-items";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";
import { formatCents } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface AdditionalConceptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  currency: string;
  participants: readonly RoomParticipantSummary[];
  tickets: readonly TicketDetailSummary[];
  existingConcepts: readonly RoomAdditionalConceptDetail[];
  editingConcept?: RoomAdditionalConceptDetail | null;
  defaultTicketId?: string | null;
}

const CONCEPT_TYPE_OPTIONS: Array<{ value: ConceptType; label: string; hint: string }> = [
  {
    value: "discount",
    label: "Descuento",
    hint: "Resta al total y reduce la base de propinas globales.",
  },
  { value: "tax", label: "Impuesto / Tasa", hint: "Suma impuesto o tasa adicional." },
  {
    value: "tip",
    label: "Propina",
    hint: "Global porcentual: se aplica tras descuentos globales.",
  },
  { value: "other", label: "Otros gastos", hint: "Servicio, cubierto, gestión o suplemento." },
];

const DISTRIBUTION_OPTIONS: Array<{
  value: ConceptDistributionMethod;
  label: string;
  hint: string;
}> = [
  {
    value: "proportional",
    label: "Proporcional",
    hint: "Según consumo de productos de cada participante en este ámbito.",
  },
  {
    value: "equal",
    label: "Igualitario",
    hint: "Entre todos los participantes activos y elegibles (aunque consumo = 0).",
  },
  {
    value: "manual",
    label: "Manual",
    hint: "Asigna un importe exacto por participante (solo con importe fijo).",
  },
];

function buildInitialManualTexts(
  concept: RoomAdditionalConceptDetail | null | undefined,
  eligibleParticipants: readonly RoomParticipantSummary[],
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const participant of eligibleParticipants) {
    const existing = concept?.manualAllocations.find((a) => a.participantId === participant.id);
    map[participant.id] = existing ? centsToDecimalText(existing.amountCents) : "0.00";
  }
  return map;
}

export function AdditionalConceptDialog({
  open,
  onOpenChange,
  roomId,
  currency,
  participants,
  tickets,
  existingConcepts,
  editingConcept = null,
  defaultTicketId = null,
}: AdditionalConceptDialogProps) {
  const router = useRouter();
  const activeParticipants = participants.filter((p) => p.status === "active");
  const editableTickets = tickets.filter(
    (t) => t.status !== "locked" && t.status !== "ocr_processing",
  );
  const participantMap = new Map(participants.map((p) => [p.id, p]));

  const initialTicketId = editingConcept ? editingConcept.ticketId : defaultTicketId;
  const initialEligible =
    initialTicketId !== null
      ? activeParticipants.filter((p) => {
          const tkt = tickets.find((t) => t.id === initialTicketId);
          return tkt ? tkt.eligibleParticipantIds.includes(p.id) : true;
        })
      : activeParticipants;

  const [label, setLabel] = useState(editingConcept?.label ?? "");
  const [conceptType, setConceptType] = useState<ConceptType>(editingConcept?.conceptType ?? "tip");
  const [ticketId, setTicketId] = useState<string | null>(initialTicketId);
  const [inputMode, setInputMode] = useState<ConceptInputMode>(
    editingConcept?.inputMode ?? "fixed_amount",
  );
  const [amountText, setAmountText] = useState(
    editingConcept && editingConcept.inputMode === "fixed_amount"
      ? centsToDecimalText(editingConcept.amountCents)
      : "",
  );
  const [percentageText, setPercentageText] = useState(
    editingConcept && editingConcept.percentageValue !== null
      ? String(editingConcept.percentageValue)
      : "10",
  );
  const [distributionMethod, setDistributionMethod] = useState<ConceptDistributionMethod>(
    editingConcept?.distributionMethod ?? "proportional",
  );
  const [manualTextByParticipant, setManualTextByParticipant] = useState<Record<string, string>>(
    () => buildInitialManualTexts(editingConcept, initialEligible),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const syncKey = `${open ? "1" : "0"}:${editingConcept?.id ?? "new"}:${defaultTicketId ?? "room"}`;
  const [lastSyncKey, setLastSyncKey] = useState(syncKey);
  if (lastSyncKey !== syncKey) {
    setLastSyncKey(syncKey);
    const nextTicketId = editingConcept ? editingConcept.ticketId : defaultTicketId;
    const nextEligible =
      nextTicketId !== null
        ? activeParticipants.filter((p) => {
            const tkt = tickets.find((t) => t.id === nextTicketId);
            return tkt ? tkt.eligibleParticipantIds.includes(p.id) : true;
          })
        : activeParticipants;
    setLabel(editingConcept?.label ?? "");
    setConceptType(editingConcept?.conceptType ?? "tip");
    setTicketId(nextTicketId);
    setInputMode(editingConcept?.inputMode ?? "fixed_amount");
    setAmountText(
      editingConcept && editingConcept.inputMode === "fixed_amount"
        ? centsToDecimalText(editingConcept.amountCents)
        : "",
    );
    setPercentageText(
      editingConcept && editingConcept.percentageValue !== null
        ? String(editingConcept.percentageValue)
        : "10",
    );
    setDistributionMethod(editingConcept?.distributionMethod ?? "proportional");
    setManualTextByParticipant(buildInitialManualTexts(editingConcept, nextEligible));
    setErrorMessage(null);
  }

  const scopedParticipants =
    ticketId !== null
      ? activeParticipants.filter((p) => {
          const tkt = tickets.find((t) => t.id === ticketId);
          return tkt ? tkt.eligibleParticipantIds.includes(p.id) : false;
        })
      : activeParticipants;

  const selectedTicket = ticketId ? (tickets.find((t) => t.id === ticketId) ?? null) : null;
  const parsedAmountCents =
    inputMode === "fixed_amount" ? (decimalTextToCents(amountText) ?? 0) : 0;
  const parsedPercentageRaw = Number(percentageText.trim().replace(",", "."));
  const parsedPercentage =
    inputMode === "percentage" &&
    percentageText.trim().length > 0 &&
    Number.isFinite(parsedPercentageRaw) &&
    parsedPercentageRaw >= 0 &&
    parsedPercentageRaw <= 100
      ? Math.round(parsedPercentageRaw * 10_000) / 10_000
      : null;

  const manualAllocations = scopedParticipants.map((participant) => ({
    participantId: participant.id,
    amountCents: decimalTextToCents(manualTextByParticipant[participant.id] ?? "0") ?? 0,
  }));
  const manualSumCents = manualAllocations.reduce((acc, row) => acc + row.amountCents, 0);
  const manualRemainingCents = parsedAmountCents - manualSumCents;
  const hasInvalidManualRow = scopedParticipants.some((participant) => {
    const cents = decimalTextToCents(manualTextByParticipant[participant.id] ?? "0");
    return cents === null || cents > parsedAmountCents;
  });

  const duplicateVatBlocked =
    selectedTicket !== null &&
    selectedTicket.pricesIncludeVat &&
    conceptType === "tax" &&
    inputMode === "percentage";

  const livePreview = previewDraftConceptDistribution({
    roomId,
    draftConceptId: editingConcept?.id ?? null,
    ticketId,
    conceptType,
    label,
    inputMode,
    percentageValue: parsedPercentage,
    amountCents: parsedAmountCents,
    distributionMethod,
    manualAllocations,
    participants,
    tickets,
    existingConcepts,
  });

  function handleSplitManualEqually() {
    if (scopedParticipants.length === 0) return;
    const eq = allocateCentsEqually(
      parsedAmountCents,
      scopedParticipants.map((p) => p.id),
    );
    const next: Record<string, string> = {};
    for (const participant of scopedParticipants) {
      next[participant.id] = centsToDecimalText(eq.sharesById[participant.id]?.allocatedCents ?? 0);
    }
    setManualTextByParticipant(next);
  }

  function handleInputModeChange(nextMode: ConceptInputMode) {
    setInputMode(nextMode);
    if (nextMode === "percentage" && distributionMethod === "manual") {
      setDistributionMethod("proportional");
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setErrorMessage("Introduce un nombre descriptivo para el concepto adicional.");
      return;
    }

    if (duplicateVatBlocked) {
      setErrorMessage(
        "Este ticket tiene precios con IVA incluido. Usa un impuesto fijo para tasas específicas o cambia el modo de IVA en la revisión del ticket.",
      );
      return;
    }

    if (inputMode === "percentage") {
      if (parsedPercentage === null) {
        setErrorMessage("Introduce un porcentaje válido entre 0 % y 100 %.");
        return;
      }
      if (distributionMethod === "manual") {
        setErrorMessage("El reparto manual requiere utilizar importe fijo.");
        return;
      }
    } else {
      const explicitCents = decimalTextToCents(amountText);
      if (explicitCents === null) {
        setErrorMessage("Introduce un importe válido en formato decimal no negativo.");
        return;
      }

      if (distributionMethod === "manual") {
        if (hasInvalidManualRow) {
          setErrorMessage(
            "Revisa las asignaciones manuales: ninguna puede ser inválida ni superar el total del concepto.",
          );
          return;
        }
        if (manualSumCents !== explicitCents) {
          setErrorMessage(
            `La suma asignada (${formatCents(manualSumCents, currency)}) debe coincidir exactamente con el importe del concepto (${formatCents(explicitCents, currency)}).`,
          );
          return;
        }
      }
    }

    setIsSubmitting(true);
    try {
      const result = await upsertAdditionalConceptAction({
        roomId,
        conceptId: editingConcept?.id ?? null,
        ticketId,
        conceptType,
        label: trimmedLabel,
        inputMode,
        percentageValue: inputMode === "percentage" ? parsedPercentage : null,
        amountCents: inputMode === "fixed_amount" ? parsedAmountCents : null,
        distributionMethod,
        manualAllocations:
          inputMode === "fixed_amount" && distributionMethod === "manual" ? manualAllocations : [],
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      toast.success(
        editingConcept
          ? `Concepto "${trimmedLabel}" actualizado`
          : `Concepto "${trimmedLabel}" añadido`,
      );
      router.refresh();
      onOpenChange(false);
    } catch {
      setErrorMessage("Error de red al guardar el concepto adicional.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {editingConcept ? "Editar concepto adicional" : "Nuevo concepto adicional"}
          </DialogTitle>
          <DialogDescription>
            Configura descuentos, propinas, impuestos o gastos globales de sala o por ticket. Los
            conceptos porcentuales globales se calculan tras los descuentos globales.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <Alert variant="destructive">
              <AlertTitle>No se pudo guardar el concepto</AlertTitle>
              <AlertDescription className="text-xs">{errorMessage}</AlertDescription>
            </Alert>
          )}

          {duplicateVatBlocked && (
            <Alert>
              <AlertTriangle className="size-4" aria-hidden="true" />
              <AlertTitle className="text-xs font-semibold">
                Prevención de doble imposición de IVA
              </AlertTitle>
              <AlertDescription className="text-xs">
                El ticket «{selectedTicket.title}» ya tiene configurados sus productos con{" "}
                <strong>IVA incluido</strong>. Para evitar duplicar impuestos, selecciona un
                impuesto de importe fijo (p. ej. tasa turística) o edita el IVA desde la revisión
                del ticket.
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="space-y-1 sm:col-span-7">
              <label
                htmlFor="concept-label-input"
                className="text-foreground block text-xs font-semibold"
              >
                Nombre del concepto *
              </label>
              <Input
                id="concept-label-input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ej. Propina 10 %, Descuento grupo, Servicio mesa"
                maxLength={120}
                disabled={isSubmitting}
                autoFocus
              />
            </div>

            <div className="space-y-1 sm:col-span-5">
              <label
                htmlFor="concept-scope-select"
                className="text-foreground block text-xs font-semibold"
              >
                Ámbito de aplicación
              </label>
              <select
                id="concept-scope-select"
                value={ticketId ?? ""}
                onChange={(e) => setTicketId(e.target.value ? e.target.value : null)}
                disabled={isSubmitting}
                className="border-input bg-background text-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-xs shadow-xs focus-visible:ring-1 focus-visible:outline-none"
              >
                <option value="">Toda la sala (global)</option>
                {editableTickets.map((tkt) => (
                  <option key={tkt.id} value={tkt.id}>
                    Ticket: {tkt.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Concept Type */}
          <div className="space-y-1.5">
            <span className="text-foreground block text-xs font-semibold">Tipo de concepto</span>
            <div className="grid gap-2 sm:grid-cols-4">
              {CONCEPT_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setConceptType(opt.value)}
                  className={cn(
                    "rounded-xl border p-2.5 text-left transition-all",
                    conceptType === opt.value
                      ? "border-primary bg-primary-subtle/35 ring-primary/25 ring-2"
                      : "border-border bg-secondary/20 hover:border-border-strong",
                  )}
                >
                  <div className="text-foreground text-xs font-semibold">{opt.label}</div>
                  <div className="text-muted-foreground mt-0.5 text-[10px] leading-snug">
                    {opt.hint}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Input Mode + Value */}
          <div className="border-border bg-secondary/20 grid gap-3 rounded-xl border p-3.5 sm:grid-cols-12">
            <div className="space-y-1.5 sm:col-span-6">
              <span className="text-foreground block text-xs font-semibold">Modo de cálculo</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleInputModeChange("fixed_amount")}
                  className={cn(
                    "rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors",
                    inputMode === "fixed_amount"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-secondary",
                  )}
                >
                  Importe fijo ({currency})
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleInputModeChange("percentage")}
                  className={cn(
                    "rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors",
                    inputMode === "percentage"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-secondary",
                  )}
                >
                  Porcentaje (%)
                </button>
              </div>
            </div>

            <div className="space-y-1 sm:col-span-6">
              {inputMode === "fixed_amount" ? (
                <>
                  <label
                    htmlFor="concept-amount-input"
                    className="text-foreground block text-xs font-semibold"
                  >
                    Importe total ({currency}) *
                  </label>
                  <Input
                    id="concept-amount-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={amountText}
                    onChange={(e) => setAmountText(e.target.value)}
                    placeholder="0.00"
                    disabled={isSubmitting}
                    className="font-mono"
                  />
                </>
              ) : (
                <>
                  <label
                    htmlFor="concept-percentage-input"
                    className="text-foreground block text-xs font-semibold"
                  >
                    Porcentaje (%) *
                  </label>
                  <Input
                    id="concept-percentage-input"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={percentageText}
                    onChange={(e) => setPercentageText(e.target.value)}
                    placeholder="10"
                    disabled={isSubmitting}
                    className="font-mono"
                  />
                </>
              )}
            </div>
          </div>

          {/* Distribution Method */}
          <div className="space-y-1.5">
            <span className="text-foreground block text-xs font-semibold">Método de reparto</span>
            <div className="grid gap-2 sm:grid-cols-3">
              {DISTRIBUTION_OPTIONS.map((opt) => {
                const disabledOption =
                  isSubmitting || (opt.value === "manual" && inputMode === "percentage");
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={disabledOption}
                    onClick={() => setDistributionMethod(opt.value)}
                    className={cn(
                      "rounded-xl border p-2.5 text-left transition-all",
                      distributionMethod === opt.value
                        ? "border-primary bg-primary-subtle/35 ring-primary/25 ring-2"
                        : "border-border bg-secondary/20 hover:border-border-strong",
                      disabledOption && "cursor-not-allowed opacity-50",
                    )}
                  >
                    <div className="text-foreground text-xs font-semibold">{opt.label}</div>
                    <div className="text-muted-foreground mt-0.5 text-[10px] leading-snug">
                      {opt.hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Manual Participant Allocations */}
          {distributionMethod === "manual" && inputMode === "fixed_amount" && (
            <div className="border-border bg-secondary/15 space-y-3 rounded-xl border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-foreground text-xs font-semibold">
                    Asignación manual por participante
                  </h4>
                  <p className="text-muted-foreground text-[11px]">
                    La suma asignada debe coincidir exactamente con{" "}
                    <strong className="font-mono">
                      {formatCents(parsedAmountCents, currency)}
                    </strong>
                    .
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleSplitManualEqually}
                  disabled={isSubmitting || scopedParticipants.length === 0}
                  className="h-7 text-xs"
                >
                  Repartir a partes iguales
                </Button>
              </div>

              {scopedParticipants.length === 0 ? (
                <p className="text-destructive text-xs">
                  No hay participantes activos y elegibles disponibles en este ámbito.
                </p>
              ) : (
                <div className="space-y-2">
                  {scopedParticipants.map((participant) => {
                    const rowCents = decimalTextToCents(
                      manualTextByParticipant[participant.id] ?? "0",
                    );
                    const rowInvalid = rowCents === null || rowCents > parsedAmountCents;
                    return (
                      <div
                        key={participant.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/80 px-3 py-2"
                      >
                        <span className="text-foreground text-xs font-medium">
                          {participant.displayName}
                        </span>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={manualTextByParticipant[participant.id] ?? "0.00"}
                            onChange={(e) =>
                              setManualTextByParticipant((prev) => ({
                                ...prev,
                                [participant.id]: e.target.value,
                              }))
                            }
                            disabled={isSubmitting}
                            aria-label={`Importe manual para ${participant.displayName}`}
                            className={cn(
                              "h-8 w-28 text-right font-mono text-xs",
                              rowInvalid && "border-destructive text-destructive",
                            )}
                          />
                          <span className="text-muted-foreground font-mono text-[11px]">
                            {currency}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-2 font-mono text-xs">
                <span className="text-muted-foreground">
                  Asignado: {formatCents(manualSumCents, currency)} /{" "}
                  {formatCents(parsedAmountCents, currency)}
                </span>
                <span
                  className={cn(
                    "font-semibold",
                    manualRemainingCents === 0 ? "text-foreground" : "text-destructive",
                  )}
                >
                  {manualRemainingCents === 0
                    ? "Suma cuadrada exactamente"
                    : `Diferencia: ${formatCents(manualRemainingCents, currency)}`}
                </span>
              </div>
            </div>
          )}

          {/* Live Financial Engine Preview */}
          <div className="border-border bg-background/80 space-y-2 rounded-xl border p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-foreground font-semibold">Vista previa del cálculo</span>
              <span className="text-muted-foreground font-mono text-[11px]">
                Base de ámbito: {formatCents(livePreview.percentageBaseCents, currency)} · Importe:{" "}
                <strong className="text-foreground">
                  {conceptType === "discount" ? "-" : "+"}
                  {formatCents(livePreview.resolvedAmountCents, currency)}
                </strong>
              </span>
            </div>

            {!livePreview.ok ? (
              <p className="text-muted-foreground text-[11px]">{livePreview.error}</p>
            ) : (
              <div className="space-y-1">
                {Object.values(livePreview.breakdown.perParticipant).length === 0 ? (
                  <p className="text-muted-foreground text-[11px]">
                    Sin destinatarios asignados con los datos actuales.
                  </p>
                ) : (
                  Object.values(livePreview.breakdown.perParticipant).map((share) => {
                    const p = participantMap.get(share.id);
                    return (
                      <div
                        key={share.id}
                        className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]"
                      >
                        <span className="text-foreground font-sans font-medium">
                          {p?.displayName ?? share.id}
                        </span>
                        <span className="text-muted-foreground">
                          {conceptType === "discount" ? "-" : "+"}
                          {formatCents(share.allocatedCents, currency)}
                          {share.centAdjustmentCents !== 0 && " (ajuste ±1 cént.)"}
                        </span>
                      </div>
                    );
                  })
                )}
                {livePreview.unallocatedCents > 0 && (
                  <p className="text-amber-700 text-[11px] dark:text-amber-300">
                    Quedan {formatCents(livePreview.unallocatedCents, currency)} sin asignar porque
                    todavía no hay consumos con peso positivo en este ámbito para el reparto
                    proporcional.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                isSubmitting ||
                duplicateVatBlocked ||
                (distributionMethod === "manual" &&
                  (hasInvalidManualRow || manualRemainingCents !== 0))
              }
              className="gap-1.5"
            >
              {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              <span>{editingConcept ? "Guardar cambios" : "Añadir concepto"}</span>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
