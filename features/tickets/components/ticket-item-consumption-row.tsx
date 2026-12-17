"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Minus, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { canAssignConsumptionQuantity } from "@/features/consumptions/services/consumption-allocation";
import type { ItemConsumptionEntry } from "@/features/consumptions/types/consumption";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { upsertConsumptionAction } from "@/features/tickets/actions/ticket.actions";
import type { TicketItemDetail, TicketStatus } from "@/features/tickets/types/ticket-domain";
import { formatCents, formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface TicketItemConsumptionRowProps {
  roomId: string;
  currency: string;
  ticketStatus: TicketStatus;
  isRoomMutable: boolean;
  isHost: boolean;
  currentParticipantId: string;
  currentParticipantEligible: boolean;
  eligibleParticipants: readonly RoomParticipantSummary[];
  participantNameMap: ReadonlyMap<string, RoomParticipantSummary>;
  item: TicketItemDetail;
}

function roundToFourDecimals(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function TicketItemConsumptionRow({
  roomId,
  currency,
  ticketStatus,
  isRoomMutable,
  isHost,
  currentParticipantId,
  currentParticipantEligible,
  eligibleParticipants,
  participantNameMap,
  item,
}: TicketItemConsumptionRowProps) {
  const router = useRouter();
  const canEditOwn = isRoomMutable && ticketStatus === "active" && currentParticipantEligible;
  const canHostAssignOthers = isHost && isRoomMutable && ticketStatus === "active";

  const [targetParticipantId, setTargetParticipantId] = useState<string>(currentParticipantId);
  const effectiveTargetId =
    canHostAssignOthers && eligibleParticipants.some((p) => p.id === targetParticipantId)
      ? targetParticipantId
      : currentParticipantId;

  const existingForTarget =
    item.consumptions.find((entry) => entry.participantId === effectiveTargetId)?.quantity ?? 0;

  const [draftQty, setDraftQty] = useState<string>(String(existingForTarget));
  const [prevTargetSnapshot, setPrevTargetSnapshot] = useState<{
    targetId: string;
    qty: number;
  }>({ targetId: effectiveTargetId, qty: existingForTarget });
  const [isSaving, setIsSaving] = useState(false);

  if (
    prevTargetSnapshot.targetId !== effectiveTargetId ||
    prevTargetSnapshot.qty !== existingForTarget
  ) {
    setPrevTargetSnapshot({ targetId: effectiveTargetId, qty: existingForTarget });
    setDraftQty(String(existingForTarget));
  }

  const consumptionEntries: ItemConsumptionEntry[] = item.consumptions.map((entry) => ({
    id: entry.id,
    ticketItemId: entry.ticketItemId,
    ticketId: item.ticketId,
    participantId: entry.participantId,
    quantity: entry.quantity,
    source: entry.assignmentSource,
    status: entry.allocationStatus,
  }));

  const otherAssigned = item.consumptions
    .filter((entry) => entry.participantId !== effectiveTargetId)
    .reduce((sum, entry) => sum + entry.quantity, 0);
  const maxForTarget = Math.max(0, roundToFourDecimals(item.quantity - otherAssigned));

  async function submitQuantity(nextQuantity: number) {
    if (isSaving) return;

    const normalized = roundToFourDecimals(nextQuantity);
    const guard = canAssignConsumptionQuantity(
      item.quantity,
      consumptionEntries,
      effectiveTargetId,
      normalized,
    );
    if (!guard.allowed) {
      toast.error(guard.reason ?? "No puedes superar la cantidad disponible.");
      return;
    }

    setIsSaving(true);
    try {
      const result = await upsertConsumptionAction({
        roomId,
        ticketItemId: item.id,
        participantId: effectiveTargetId,
        quantity: normalized,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setDraftQty(String(normalized));
      toast.success(
        normalized === 0
          ? `Consumo liberado en "${item.name}"`
          : `Consumo guardado (${formatQuantity(normalized)} ${item.unitOfMeasure})`,
      );
      router.refresh();
    } catch {
      toast.error("Error de red al guardar el consumo.");
    } finally {
      setIsSaving(false);
    }
  }

  function handleSaveInput() {
    const parsed = Number(draftQty.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 0) {
      toast.error("Introduce una cantidad numérica válida (0 o positiva).");
      return;
    }
    void submitQuantity(parsed);
  }

  const leftoverRange = item.allocation.leftoverPerEligibleRangeCents;
  const leftoverRangeLabel =
    leftoverRange && item.allocation.leftoverPoolCents > 0
      ? leftoverRange[0] === leftoverRange[1]
        ? `${formatCents(leftoverRange[0], currency)} / pers.`
        : `${formatCents(leftoverRange[0], currency)}–${formatCents(leftoverRange[1], currency)} / pers.`
      : null;

  const canModifyTarget =
    (effectiveTargetId === currentParticipantId && canEditOwn) || canHostAssignOthers;

  return (
    <div className="border-border bg-card/70 space-y-2.5 rounded-xl border p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-foreground text-sm font-semibold">{item.name}</span>
            {item.promoLabel && (
              <Badge variant="secondary" className="text-[11px]">
                {item.promoLabel}
              </Badge>
            )}
          </div>
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-xs">
            <span>
              Total: {formatQuantity(item.quantity)} {item.unitOfMeasure}
            </span>
            <span>Unitario: {formatCents(item.unitPriceCents, currency)}</span>
            {item.lineDiscountCents > 0 && (
              <span>Dto.: -{formatCents(item.lineDiscountCents, currency)}</span>
            )}
          </div>
          {item.note && <p className="text-muted-foreground text-xs">{item.note}</p>}
        </div>

        <div className="text-right">
          <div className="text-foreground font-mono text-sm font-bold">
            {formatCents(item.totalPriceCents, currency)}
          </div>
          <div className="text-muted-foreground font-mono text-[11px]">
            Asignado {formatQuantity(item.allocation.assignedQuantity)} /{" "}
            {formatQuantity(item.quantity)}
          </div>
        </div>
      </div>

      {/* Explicit consumptions & dynamic leftover distribution */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {item.consumptions.map((entry) => {
          const person = participantNameMap.get(entry.participantId);
          const label = person ? person.shortName : "Participante";
          return (
            <Badge
              key={entry.id}
              variant={entry.participantId === currentParticipantId ? "default" : "outline"}
              className="gap-1 font-mono text-[11px]"
            >
              <span>{label}:</span>
              <span>{formatQuantity(entry.quantity)}</span>
              {entry.allocationStatus === "frozen" && (
                <span className="opacity-70">(congelado)</span>
              )}
            </Badge>
          );
        })}

        {item.allocation.leftoverQuantity > 0 && (
          <Badge variant="secondary" className="font-mono text-[11px]">
            Sobrante {formatQuantity(item.allocation.leftoverQuantity)} {item.unitOfMeasure} ·{" "}
            {formatCents(item.allocation.leftoverPoolCents, currency)}
            {leftoverRangeLabel ? ` (${leftoverRangeLabel})` : ""}
          </Badge>
        )}

        {item.allocation.unassignedCents > 0 && (
          <Badge variant="destructive" className="font-mono text-[11px]">
            Sin elegibles para sobrante ({formatCents(item.allocation.unassignedCents, currency)})
          </Badge>
        )}
      </div>

      {/* Interactive consumption controls when ticket is active & room is mutable */}
      {canModifyTarget && (
        <div className="border-border/80 bg-secondary/25 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {canHostAssignOthers ? (
              <select
                aria-label={`Participante para consumo en ${item.name}`}
                value={effectiveTargetId}
                onChange={(e) => setTargetParticipantId(e.target.value)}
                disabled={isSaving}
                className="border-input bg-background text-foreground h-8 rounded-md border px-2 text-xs font-medium"
              >
                {eligibleParticipants.map((participant) => (
                  <option key={participant.id} value={participant.id}>
                    {participant.id === currentParticipantId
                      ? `Tú (${participant.shortName})`
                      : participant.shortName}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-foreground text-xs font-medium">Tu consumo:</span>
            )}
            <span className="text-muted-foreground font-mono text-[11px]">
              Máx. disp: {formatQuantity(maxForTarget)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="icon"
              variant="outline"
              className="size-8"
              disabled={isSaving || existingForTarget <= 0}
              onClick={() =>
                void submitQuantity(Math.max(0, roundToFourDecimals(existingForTarget - 1)))
              }
              title="Restar 1"
              aria-label={`Restar 1 a ${item.name}`}
            >
              <Minus className="size-3.5" aria-hidden="true" />
            </Button>

            <Input
              type="number"
              min={0}
              max={maxForTarget}
              step="any"
              aria-label={`Cantidad consumida de ${item.name}`}
              value={draftQty}
              onChange={(e) => setDraftQty(e.target.value)}
              disabled={isSaving}
              className={cn("h-8 w-20 text-center font-mono text-xs")}
            />

            <Button
              type="button"
              size="icon"
              variant="outline"
              className="size-8"
              disabled={isSaving || existingForTarget >= maxForTarget}
              onClick={() =>
                void submitQuantity(
                  Math.min(maxForTarget, roundToFourDecimals(existingForTarget + 1)),
                )
              }
              title="Sumar 1"
              aria-label={`Sumar 1 a ${item.name}`}
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              size="sm"
              variant="default"
              className="h-8 gap-1 px-2.5 text-xs"
              disabled={isSaving}
              onClick={handleSaveInput}
            >
              <Check className="size-3.5" aria-hidden="true" />
              <span>Guardar</span>
            </Button>

            {existingForTarget > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-xs"
                disabled={isSaving}
                onClick={() => void submitQuantity(0)}
                title="Poner a 0"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
