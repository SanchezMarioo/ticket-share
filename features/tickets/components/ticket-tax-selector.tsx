"use client";

import { Input } from "@/components/ui/input";
import {
  computeTicketTaxSummary,
  formatVatPercentage,
  normalizeVatPercentage,
  VAT_PRESET_RATES,
  type VatRateSelection,
} from "@/features/tickets/services/ticket-tax";
import type { TicketAdditionalConceptSummary } from "@/features/tickets/types/ticket-domain";
import { formatCents } from "@/lib/formatters";
import { cn } from "@/lib/utils";

/**
 * Parses and validates the active VAT percentage from the UI selector state.
 * Returns `null` if `rateSelection === "custom"` and the text is invalid or out of `[0, 100]`.
 */
export function parseVatPercentageInput(
  rateSelection: VatRateSelection,
  customRateText: string,
): number | null {
  if (rateSelection !== "custom") {
    return Number(rateSelection);
  }
  const normalizedText = customRateText.trim().replace(",", ".");
  if (!normalizedText) {
    return null;
  }
  const parsed = Number(normalizedText);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return null;
  }
  try {
    return normalizeVatPercentage(parsed);
  } catch {
    return null;
  }
}

interface TicketTaxSelectorProps {
  idPrefix: string;
  currency: string;
  pricesIncludeVat: boolean;
  rateSelection: VatRateSelection;
  customRateText: string;
  itemsSubtotalCents: number;
  declaredTotalCents: number | null;
  otherConcepts?: ReadonlyArray<
    Pick<
      TicketAdditionalConceptSummary,
      "conceptType" | "amountCents" | "inputMode" | "percentageValue"
    >
  >;
  hasFixedTaxFallback?: boolean;
  fixedTaxFallbackCents?: number;
  disabled?: boolean;
  showTotalsPreview?: boolean;
  onPricesIncludeVatChange: (next: boolean) => void;
  onRateSelectionChange: (next: VatRateSelection) => void;
  onCustomRateTextChange: (next: string) => void;
}

export function TicketTaxSelector({
  idPrefix,
  currency,
  pricesIncludeVat,
  rateSelection,
  customRateText,
  itemsSubtotalCents,
  declaredTotalCents,
  otherConcepts = [],
  hasFixedTaxFallback = false,
  fixedTaxFallbackCents,
  disabled = false,
  showTotalsPreview = true,
  onPricesIncludeVatChange,
  onRateSelectionChange,
  onCustomRateTextChange,
}: TicketTaxSelectorProps) {
  const parsedPct = pricesIncludeVat
    ? null
    : parseVatPercentageInput(rateSelection, customRateText);
  const customInvalid = !pricesIncludeVat && rateSelection === "custom" && parsedPct === null;

  const summary = computeTicketTaxSummary({
    pricesIncludeVat,
    vatPercentage: parsedPct,
    fixedTaxFallbackCents:
      parsedPct === null && hasFixedTaxFallback ? fixedTaxFallbackCents : undefined,
    itemsSubtotalCents,
    declaredTotalCents,
    otherConcepts,
  });

  return (
    <div className="border-border bg-secondary/20 space-y-3 rounded-xl border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-foreground block text-xs font-semibold">
            Configuración de IVA de los productos
          </span>
          <span className="text-muted-foreground block text-[11px]">
            {pricesIncludeVat
              ? "Los precios introducidos ya incluyen IVA; no se aplicará un recargo adicional."
              : "Los precios de los productos son importes sin IVA. Se sumará el porcentaje elegido al subtotal."}
          </span>
        </div>
      </div>

      {/* Mode toggle: VAT included vs Net prices + VAT */}
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onPricesIncludeVatChange(true)}
          aria-pressed={pricesIncludeVat}
          className={cn(
            "rounded-lg border px-3 py-2 text-left transition-all",
            pricesIncludeVat
              ? "border-primary bg-primary-subtle/35 ring-primary/25 ring-2"
              : "border-border bg-background/70 hover:border-border-strong",
          )}
        >
          <div className="text-foreground text-xs font-semibold">Precios con IVA incluido</div>
          <div className="text-muted-foreground text-[11px]">
            No se añade IVA adicional (ticket final con impuestos incluidos).
          </div>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onPricesIncludeVatChange(false)}
          aria-pressed={!pricesIncludeVat}
          className={cn(
            "rounded-lg border px-3 py-2 text-left transition-all",
            !pricesIncludeVat
              ? "border-primary bg-primary-subtle/35 ring-primary/25 ring-2"
              : "border-border bg-background/70 hover:border-border-strong",
          )}
        >
          <div className="text-foreground text-xs font-semibold">Precios sin IVA (+ IVA)</div>
          <div className="text-muted-foreground text-[11px]">
            Calcula el IVA sobre el subtotal neto y repártelo proporcionalmente.
          </div>
        </button>
      </div>

      {/* Rate selector when net-of-VAT */}
      {!pricesIncludeVat && (
        <div className="space-y-2 border-t border-border/70 pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-foreground text-xs font-semibold">Porcentaje de IVA</span>
            {summary.vatPercentage !== null && (
              <span className="text-muted-foreground font-mono text-[11px]">
                Aplicado: {formatVatPercentage(summary.vatPercentage)} %
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {VAT_PRESET_RATES.map((rate) => {
              const optionValue = String(rate) as VatRateSelection;
              const isSelected = rateSelection === optionValue;
              return (
                <button
                  key={rate}
                  type="button"
                  disabled={disabled}
                  aria-pressed={isSelected}
                  onClick={() => onRateSelectionChange(optionValue)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 font-mono text-xs font-semibold transition-colors",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-secondary",
                  )}
                >
                  {rate} %
                </button>
              );
            })}

            <button
              type="button"
              disabled={disabled}
              aria-pressed={rateSelection === "custom"}
              onClick={() => onRateSelectionChange("custom")}
              className={cn(
                "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors",
                rateSelection === "custom"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-secondary",
              )}
            >
              Personalizado
            </button>
          </div>

          {rateSelection === "custom" && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label
                htmlFor={`${idPrefix}-custom-vat`}
                className="text-foreground text-xs font-medium"
              >
                Porcentaje personalizado (%):
              </label>
              <Input
                id={`${idPrefix}-custom-vat`}
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={customRateText}
                onChange={(e) => onCustomRateTextChange(e.target.value)}
                placeholder="Ej. 7.5"
                disabled={disabled}
                className="h-8 w-28 font-mono text-xs"
              />
              {customInvalid && (
                <span className="text-destructive text-[11px]">
                  Introduce un porcentaje válido entre 0 % y 100 %.
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Deterministic subtotal / VAT / total preview */}
      {showTotalsPreview && (
        <div className="border-border bg-background/80 grid gap-2 rounded-lg border p-3 text-xs sm:grid-cols-4">
          <div>
            <span className="text-muted-foreground block">
              {pricesIncludeVat ? "Subtotal (IVA incluido)" : "Subtotal sin IVA"}
            </span>
            <span className="text-foreground font-mono text-sm font-bold">
              {formatCents(summary.itemsSubtotalCents, currency)}
            </span>
          </div>

          <div>
            <span className="text-muted-foreground block">
              {pricesIncludeVat
                ? "IVA adicional"
                : summary.vatPercentage !== null
                  ? `IVA (${formatVatPercentage(summary.vatPercentage)} %)`
                  : "IVA detectado"}
            </span>
            <span className="text-foreground font-mono text-sm font-bold">
              {formatCents(summary.vatAmountCents, currency)}
            </span>
          </div>

          <div>
            <span className="text-muted-foreground block">
              {pricesIncludeVat ? "Total productos" : "Total con IVA"}
            </span>
            <span className="text-foreground font-mono text-sm font-bold">
              {formatCents(summary.effectiveTotalCents, currency)}
            </span>
          </div>

          <div>
            <span className="text-muted-foreground block">
              {declaredTotalCents !== null ? "Diferencia vs impreso" : "Total impreso"}
            </span>
            <span
              className={
                summary.declaredDiscrepancyCents !== null && summary.declaredDiscrepancyCents !== 0
                  ? "text-destructive font-mono text-sm font-bold"
                  : "text-foreground font-mono text-sm font-bold"
              }
            >
              {summary.declaredDiscrepancyCents !== null
                ? formatCents(summary.declaredDiscrepancyCents, currency)
                : "No indicado"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
