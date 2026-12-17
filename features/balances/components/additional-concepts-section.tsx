"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine, Plus, Receipt, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/state-feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { deleteAdditionalConceptAction } from "@/features/balances/actions/additional-concept.actions";
import { AdditionalConceptDialog } from "@/features/balances/components/additional-concept-dialog";
import { calculateRoomConceptsPreview } from "@/features/balances/services/concept-preview";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import type { RoomDetailRecord, RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { isRoomMutableStatus } from "@/features/rooms/types/room-domain";
import { formatVatPercentage } from "@/features/tickets/services/ticket-tax";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";
import { formatCents } from "@/lib/formatters";

interface AdditionalConceptsSectionProps {
  room: RoomDetailRecord;
  isHost: boolean;
  currentParticipant: RoomParticipantSummary;
  participants: readonly RoomParticipantSummary[];
  tickets: readonly TicketDetailSummary[];
  concepts: readonly RoomAdditionalConceptDetail[];
}

const TYPE_LABELS: Record<RoomAdditionalConceptDetail["conceptType"], string> = {
  discount: "Descuento",
  tax: "Impuesto / IVA",
  tip: "Propina",
  other: "Otros gastos",
};

const METHOD_LABELS: Record<RoomAdditionalConceptDetail["distributionMethod"], string> = {
  proportional: "Proporcional",
  equal: "Igualitario (activos)",
  manual: "Manual",
};

export function AdditionalConceptsSection({
  room,
  isHost,
  currentParticipant,
  participants,
  tickets,
  concepts,
}: AdditionalConceptsSectionProps) {
  const router = useRouter();
  const isMutable = isRoomMutableStatus(room.status);
  const participantMap = new Map(participants.map((p) => [p.id, p]));
  const ticketMap = new Map(tickets.map((t) => [t.id, t]));

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingConcept, setEditingConcept] = useState<RoomAdditionalConceptDetail | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const preview = calculateRoomConceptsPreview({
    roomId: room.id,
    participants,
    tickets,
    concepts,
  });

  const globalConcepts = concepts.filter((c) => c.ticketId === null);
  const ticketConcepts = concepts.filter((c) => c.ticketId !== null);

  async function handleDelete(concept: RoomAdditionalConceptDetail) {
    if (busyId) return;
    setBusyId(concept.id);
    try {
      const res = await deleteAdditionalConceptAction({
        roomId: room.id,
        conceptId: concept.id,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Concepto "${concept.label}" eliminado`);
      router.refresh();
    } catch {
      toast.error("Error de red al eliminar el concepto adicional.");
    } finally {
      setBusyId(null);
    }
  }

  function renderConceptCard(concept: RoomAdditionalConceptDetail) {
    const ticket = concept.ticketId ? (ticketMap.get(concept.ticketId) ?? null) : null;
    const isTicketLocked =
      ticket !== null && (ticket.status === "locked" || ticket.status === "ocr_processing");
    const canModify = isHost && isMutable && !isTicketLocked;
    const breakdown = preview.breakdownsByConceptId[concept.id];
    const resolvedCents = breakdown ? breakdown.resolvedAmountCents : concept.amountCents;
    const shares = breakdown ? Object.values(breakdown.perParticipant) : [];
    const myShare = breakdown?.perParticipant[currentParticipant.id]?.allocatedCents ?? null;

    return (
      <div key={concept.id} className="border-border bg-card/60 space-y-3 rounded-2xl border p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <h4 className="font-display text-foreground text-sm font-bold">{concept.label}</h4>
              <Badge variant={concept.conceptType === "discount" ? "secondary" : "outline"}>
                {TYPE_LABELS[concept.conceptType]}
              </Badge>
              <Badge variant="outline" className="text-[11px]">
                {ticket ? `Ticket: ${ticket.title}` : "Global de sala"}
              </Badge>
              <Badge variant="outline" className="text-[11px]">
                {METHOD_LABELS[concept.distributionMethod]}
              </Badge>
            </div>

            <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
              <span>
                Importe:{" "}
                <strong className="text-foreground">
                  {concept.conceptType === "discount" ? "-" : "+"}
                  {formatCents(resolvedCents, room.currency)}
                </strong>
              </span>
              <span>
                {concept.inputMode === "percentage" && concept.percentageValue !== null
                  ? `Porcentaje: ${formatVatPercentage(concept.percentageValue)} %`
                  : "Importe fijo"}
              </span>
              {myShare !== null && (
                <span className="text-primary font-semibold">
                  Tu parte: {concept.conceptType === "discount" ? "-" : "+"}
                  {formatCents(myShare, room.currency)}
                </span>
              )}
            </div>
          </div>

          {canModify && (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyId === concept.id}
                onClick={() => {
                  setEditingConcept(concept);
                  setDialogOpen(true);
                }}
                className="h-8 gap-1.5 text-xs"
              >
                <PencilLine className="size-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busyId === concept.id}
                onClick={() => void handleDelete(concept)}
                className="text-destructive hover:text-destructive h-8 px-2 text-xs"
                aria-label={`Eliminar concepto ${concept.label}`}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>

        {breakdown && breakdown.unallocatedCents > 0 && (
          <p className="text-amber-700 text-xs dark:text-amber-300">
            {formatCents(breakdown.unallocatedCents, room.currency)} pendientes de asignar: el
            reparto proporcional requiere consumos asignados en este ámbito.
          </p>
        )}

        {shares.length > 0 && (
          <details className="border-border bg-secondary/20 rounded-xl border px-3 py-2 text-xs">
            <summary className="text-foreground cursor-pointer font-semibold">
              Distribución por participante ({shares.length})
            </summary>
            <div className="mt-2 space-y-1">
              {shares.map((share) => {
                const p = participantMap.get(share.id);
                return (
                  <div
                    key={share.id}
                    className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]"
                  >
                    <span className="text-foreground font-sans font-medium">
                      {p?.displayName ?? "Participante"}
                    </span>
                    <span className="text-muted-foreground">
                      {concept.conceptType === "discount" ? "-" : "+"}
                      {formatCents(share.allocatedCents, room.currency)}
                    </span>
                  </div>
                );
              })}
            </div>
          </details>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-foreground text-base font-bold">
            Conceptos adicionales ({concepts.length})
          </h2>
          <p className="text-muted-foreground text-xs">
            {isHost
              ? "Gestiona descuentos, propinas, impuestos y otros gastos por ticket o para toda la sala."
              : "Consulta cómo se calculan y reparten los conceptos adicionales aplicados en la sala."}
          </p>
        </div>

        {isHost && isMutable && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditingConcept(null);
              setDialogOpen(true);
            }}
            className="gap-1.5"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Añadir concepto</span>
          </Button>
        )}
      </div>

      {/* Closed rules transparency panel */}
      <Alert>
        <AlertTitle className="text-xs font-semibold">
          Reglas financieras aplicadas a los conceptos adicionales
        </AlertTitle>
        <AlertDescription className="text-xs">
          1) Los descuentos globales reducen primero la base antes de calcular propinas, impuestos o
          gastos porcentuales globales (<code>discount_then_tip</code>). 2) El reparto{" "}
          <strong>igualitario</strong> incluye siempre a todos los participantes activos y elegibles
          del ámbito aunque su consumo de productos sea 0. 3) El IVA configurado en cada ticket se
          mantiene sincronizado aquí sin duplicarse.
        </AlertDescription>
      </Alert>

      {/* Summary metrics for global scope */}
      <div className="border-border bg-secondary/25 grid gap-3 rounded-2xl border p-4 text-xs sm:grid-cols-4">
        <div>
          <span className="text-muted-foreground block">Subtotal productos de sala</span>
          <span className="text-foreground font-mono text-sm font-bold">
            {formatCents(preview.roomItemsTotalCents, room.currency)}
          </span>
        </div>
        <div>
          <span className="text-muted-foreground block">Descuentos globales</span>
          <span className="text-foreground font-mono text-sm font-bold">
            -{formatCents(preview.globalDiscountsTotalCents, room.currency)}
          </span>
        </div>
        <div>
          <span className="text-muted-foreground block">Base recargos tras descuento</span>
          <span className="text-foreground font-mono text-sm font-bold">
            {formatCents(preview.globalSurchargeBaseCents, room.currency)}
          </span>
        </div>
        <div>
          <span className="text-muted-foreground block">Neto conceptos globales</span>
          <span className="text-foreground font-mono text-sm font-bold">
            {preview.globalNetDeltaCents >= 0 ? "+" : ""}
            {formatCents(preview.globalNetDeltaCents, room.currency)}
          </span>
        </div>
      </div>

      {concepts.length === 0 ? (
        <EmptyState
          title="Todavía no hay conceptos adicionales"
          description={
            isHost
              ? "Añade descuentos, propinas, impuestos adicionales o gastos de servicio para repartirlos proporcional, igualitaria o manualmente."
              : "Cuando el anfitrión añada descuentos, propinas o gastos adicionales aparecerán detallados aquí."
          }
          icon={<Receipt className="size-5" aria-hidden="true" />}
          action={
            isHost && isMutable ? (
              <Button
                type="button"
                onClick={() => {
                  setEditingConcept(null);
                  setDialogOpen(true);
                }}
                className="gap-1.5"
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>Añadir primer concepto</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-5">
          {globalConcepts.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-foreground text-xs font-semibold uppercase tracking-wide">
                Conceptos globales de sala ({globalConcepts.length})
              </h3>
              <div className="space-y-3">{globalConcepts.map(renderConceptCard)}</div>
            </div>
          )}

          {ticketConcepts.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-foreground text-xs font-semibold uppercase tracking-wide">
                Conceptos por ticket ({ticketConcepts.length})
              </h3>
              <div className="space-y-3">{ticketConcepts.map(renderConceptCard)}</div>
            </div>
          )}
        </div>
      )}

      {isHost && isMutable && (
        <AdditionalConceptDialog
          open={dialogOpen}
          onOpenChange={(next) => {
            if (!next) setEditingConcept(null);
            setDialogOpen(next);
          }}
          roomId={room.id}
          currency={room.currency}
          participants={participants}
          tickets={tickets}
          existingConcepts={concepts}
          editingConcept={editingConcept}
        />
      )}
    </div>
  );
}
