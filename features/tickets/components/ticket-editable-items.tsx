"use client";

import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCents } from "@/lib/formatters";

export interface EditableTicketLineRow {
  localKey: string;
  id?: string | null;
  name: string;
  quantityText: string;
  unitOfMeasure: string;
  unitPriceText: string;
  lineDiscountText: string;
  totalPriceText: string;
  promoLabel: string;
  note: string;
  assignedConsumptionsQty?: number;
}

export function decimalTextToCents(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) return 0;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const cents = Math.round(parsed * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function centsToDecimalText(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function createEmptyEditableRow(): EditableTicketLineRow {
  return {
    localKey: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    id: null,
    name: "",
    quantityText: "1",
    unitOfMeasure: "unit",
    unitPriceText: "0.00",
    lineDiscountText: "0.00",
    totalPriceText: "0.00",
    promoLabel: "",
    note: "",
    assignedConsumptionsQty: 0,
  };
}

interface TicketEditableItemsProps {
  currency: string;
  rows: EditableTicketLineRow[];
  disabled?: boolean;
  onChange: (rows: EditableTicketLineRow[]) => void;
}

export function TicketEditableItems({
  currency,
  rows,
  disabled = false,
  onChange,
}: TicketEditableItemsProps) {
  function updateRow(localKey: string, patch: Partial<EditableTicketLineRow>, recalcTotal = false) {
    onChange(
      rows.map((row) => {
        if (row.localKey !== localKey) return row;
        const next = { ...row, ...patch };
        if (recalcTotal) {
          const qty = Number(next.quantityText.replace(",", "."));
          const unitCents = decimalTextToCents(next.unitPriceText);
          const discountCents = decimalTextToCents(next.lineDiscountText) ?? 0;
          if (Number.isFinite(qty) && qty > 0 && unitCents !== null) {
            const net = Math.max(0, Math.round(qty * unitCents) - discountCents);
            next.totalPriceText = centsToDecimalText(net);
          }
        }
        return next;
      }),
    );
  }

  function removeRow(localKey: string) {
    onChange(rows.filter((row) => row.localKey !== localKey));
  }

  function addRow() {
    onChange([...rows, createEmptyEditableRow()]);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-foreground text-xs font-semibold">Productos ({rows.length})</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={addRow}
          className="h-8 gap-1.5 text-xs"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>Añadir producto</span>
        </Button>
      </div>

      {rows.length === 0 ? (
        <div className="border-border text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">
          Todavía no hay productos en este ticket. Añade al menos uno antes de publicar.
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row, idx) => {
            const totalCents = decimalTextToCents(row.totalPriceText);
            const hasConsumptions = (row.assignedConsumptionsQty ?? 0) > 0;
            return (
              <div
                key={row.localKey}
                className="border-border bg-secondary/20 space-y-2.5 rounded-xl border p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground font-mono text-[11px]">
                      Línea #{idx + 1}
                    </span>
                    {hasConsumptions && (
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        {row.assignedConsumptionsQty} ya consumido(s)
                      </Badge>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => removeRow(row.localKey)}
                    className="text-destructive hover:text-destructive h-7 gap-1 px-2 text-xs"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>Quitar</span>
                  </Button>
                </div>

                <div className="grid gap-2 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-5">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Producto *
                    </label>
                    <Input
                      value={row.name}
                      onChange={(e) => updateRow(row.localKey, { name: e.target.value })}
                      placeholder="Ej. Pizza Margarita"
                      maxLength={160}
                      disabled={disabled}
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Cantidad *
                    </label>
                    <Input
                      type="number"
                      min="0.0001"
                      step="any"
                      value={row.quantityText}
                      onChange={(e) =>
                        updateRow(row.localKey, { quantityText: e.target.value }, true)
                      }
                      disabled={disabled}
                      className="h-8 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Unidad
                    </label>
                    <select
                      value={row.unitOfMeasure}
                      onChange={(e) => updateRow(row.localKey, { unitOfMeasure: e.target.value })}
                      disabled={disabled}
                      className="border-input bg-background text-foreground h-8 w-full rounded-md border px-2 text-xs"
                    >
                      <option value="unit">ud.</option>
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                      <option value="l">l</option>
                      <option value="portion">ración</option>
                    </select>
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Neto línea ({currency}) *
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.totalPriceText}
                      onChange={(e) => updateRow(row.localKey, { totalPriceText: e.target.value })}
                      disabled={disabled}
                      className="h-8 font-mono text-xs font-semibold"
                    />
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-3">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Precio unit. ({currency})
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.unitPriceText}
                      onChange={(e) =>
                        updateRow(row.localKey, { unitPriceText: e.target.value }, true)
                      }
                      disabled={disabled}
                      className="h-8 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Dto. línea ({currency})
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.lineDiscountText}
                      onChange={(e) =>
                        updateRow(row.localKey, { lineDiscountText: e.target.value }, true)
                      }
                      disabled={disabled}
                      className="h-8 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Oferta / promo
                    </label>
                    <Input
                      value={row.promoLabel}
                      onChange={(e) => updateRow(row.localKey, { promoLabel: e.target.value })}
                      placeholder="Ej. 3x2"
                      maxLength={60}
                      disabled={disabled}
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <label className="text-muted-foreground block text-[11px] font-medium">
                      Importe validado
                    </label>
                    <div className="border-border bg-background/70 text-foreground flex h-8 items-center rounded-md border px-2.5 font-mono text-xs font-semibold">
                      {totalCents !== null ? formatCents(totalCents, currency) : "Inválido"}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
