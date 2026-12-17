"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  ReceiptText,
  Scale,
  Users,
} from "lucide-react";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { EmptyState } from "@/components/shared/state-feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  buildTicketParticipantBreakdownRows,
  type ParticipantConceptShareLine,
  type ProvisionalRoomBalanceData,
} from "@/features/balances/services/provisional-balance";
import type { ParticipantBalanceSummary } from "@/features/balances/types/financial";
import type { RoomDetailRecord, RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { formatCents, formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface RoomProvisionalBalanceSectionProps {
  room: RoomDetailRecord;
  isHost: boolean;
  currentParticipant: RoomParticipantSummary;
  participants: readonly RoomParticipantSummary[];
  provisionalBalance: ProvisionalRoomBalanceData;
  detailHref?: string;
}

const METHOD_LABEL: Record<ParticipantConceptShareLine["distributionMethod"], string> = {
  proportional: "Proporcional",
  equal: "Igualitario",
  manual: "Manual",
};

const KIND_BADGE: Record<RoomParticipantSummary["participantKind"], string | null> = {
  registered: null,
  guest: "Invitado",
  managed: "Administrado",
};

export function RoomProvisionalBalanceSection({
  room,
  isHost,
  currentParticipant,
  participants,
  provisionalBalance,
  detailHref,
}: RoomProvisionalBalanceSectionProps) {
  const {
    balance,
    publishedTicketsCount,
    hiddenDraftTicketsCount,
    activeParticipantsCount,
    additionalConceptsNetTotalCents,
    ticketMetaById,
    ticketConceptLinesByTicketAndParticipant,
    globalConceptLinesByParticipant,
    visibleParticipants,
  } = provisionalBalance;

  const participantMap = new Map(participants.map((p) => [p.id, p]));
  const [expandedParticipantIds, setExpandedParticipantIds] = useState<Record<string, boolean>>(
    () => ({
      [currentParticipant.id]: true,
    }),
  );

  function toggleParticipant(participantId: string) {
    setExpandedParticipantIds((prev) => ({
      ...prev,
      [participantId]: !prev[participantId],
    }));
  }

  const currentSummary =
    visibleParticipants.find((item) => item.participantId === currentParticipant.id) ?? null;

  const isExactReconciliation = balance.reconciliationDeltaCents === 0;

  function renderParticipantTag(p: RoomParticipantSummary | undefined) {
    if (!p) return null;
    const kindLabel = KIND_BADGE[p.participantKind];
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        {p.id === currentParticipant.id && (
          <Badge variant="default" className="px-1.5 py-0 text-[10px]">
            Tú
          </Badge>
        )}
        {kindLabel && (
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
            {kindLabel}
          </Badge>
        )}
        {p.status !== "active" && (
          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
            {p.status === "left" ? "Salió" : "Retirado"}
          </Badge>
        )}
      </span>
    );
  }

  function renderParticipantDetailBreakdown(summary: ParticipantBalanceSummary) {
    const globalLines = globalConceptLinesByParticipant[summary.participantId] ?? [];

    return (
      <div className="border-border bg-secondary/15 space-y-4 rounded-xl border p-3.5 text-xs">
        {/* Ticket-by-ticket breakdown */}
        {summary.ticketBreakdowns.length === 0 ? (
          <p className="text-muted-foreground">
            Este participante todavía no tiene cargos ni descuentos en tickets publicados.
          </p>
        ) : (
          <div className="space-y-3">
            {summary.ticketBreakdowns.map((tb) => {
              const meta = ticketMetaById[tb.ticketId];
              const conceptLines =
                ticketConceptLinesByTicketAndParticipant[
                  `${tb.ticketId}:${summary.participantId}`
                ] ?? [];

              return (
                <div
                  key={tb.ticketId}
                  className="border-border bg-background/85 space-y-2.5 rounded-lg border p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <ReceiptText className="text-primary size-3.5" aria-hidden="true" />
                      <span className="font-display text-foreground text-xs font-bold">
                        {tb.ticketTitle}
                      </span>
                      {meta && (
                        <Badge variant="outline" className="text-[10px]">
                          {meta.pricesIncludeVat ? "IVA incluido" : "Precios sin IVA"}
                        </Badge>
                      )}
                    </div>
                    <span className="text-foreground font-mono text-xs font-bold">
                      Total ticket: {formatCents(tb.totalCents, room.currency)}
                    </span>
                  </div>

                  {/* Products consumed + automatic leftover */}
                  {tb.products.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wide">
                        Productos y sobrantes
                      </span>
                      {tb.products.map((prod) => (
                        <div
                          key={prod.productId}
                          className="flex flex-wrap items-baseline justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <span className="text-foreground font-medium">{prod.productName}</span>
                            {prod.promoLabel && (
                              <span className="text-primary ml-1.5 font-mono text-[10px]">
                                [{prod.promoLabel}]
                              </span>
                            )}
                            <span className="text-muted-foreground ml-2 font-mono text-[10px]">
                              {prod.explicitQuantity > 0 &&
                                `Consumo: ${formatQuantity(prod.explicitQuantity)} (${formatCents(prod.explicitCents, room.currency)})`}
                              {prod.explicitQuantity > 0 && prod.leftoverQuantity > 0 && " · "}
                              {prod.leftoverQuantity > 0 &&
                                `Sobrante: ${formatQuantity(prod.leftoverQuantity)} (${formatCents(prod.leftoverCents, room.currency)})`}
                            </span>
                          </div>
                          <span className="text-foreground font-mono font-semibold">
                            {formatCents(prod.totalCents, room.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Ticket concepts breakdown (VAT, additional taxes, discounts, tips, others) */}
                  {(conceptLines.length > 0 || tb.manualExpensesCents > 0) && (
                    <div className="space-y-1 border-t border-border/60 pt-2">
                      <span className="text-muted-foreground block text-[11px] font-semibold uppercase tracking-wide">
                        Conceptos del ticket
                      </span>
                      {conceptLines.map((line) => (
                        <div
                          key={line.conceptId}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="text-muted-foreground">
                            {line.isVatConcept
                              ? `Parte del IVA (${line.label})`
                              : line.conceptType === "tax"
                                ? `Impuesto adicional (${line.label})`
                                : line.label}{" "}
                            <span className="font-mono text-[10px]">
                              · {METHOD_LABEL[line.distributionMethod]}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "font-mono font-medium",
                              line.conceptType === "discount"
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-foreground",
                            )}
                          >
                            {line.conceptType === "discount" ? "-" : "+"}
                            {formatCents(line.amountCents, room.currency)}
                          </span>
                        </div>
                      ))}
                      {tb.manualExpensesCents > 0 && (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">Gastos manuales del ticket</span>
                          <span className="text-foreground font-mono font-medium">
                            +{formatCents(tb.manualExpensesCents, room.currency)}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Room-global concepts for this participant */}
        {(globalLines.length > 0 || summary.globalManualExpensesCents > 0) && (
          <div className="border-border bg-background/85 space-y-2 rounded-lg border p-3">
            <span className="font-display text-foreground block text-xs font-bold">
              Conceptos globales de la sala
            </span>
            <div className="space-y-1">
              {globalLines.map((line) => (
                <div
                  key={line.conceptId}
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <span className="text-muted-foreground">
                    {line.label}{" "}
                    <span className="font-mono text-[10px]">
                      · {METHOD_LABEL[line.distributionMethod]}
                      {line.conceptType === "tip" ? " (tras descuento global)" : ""}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "font-mono font-medium",
                      line.conceptType === "discount"
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-foreground",
                    )}
                  >
                    {line.conceptType === "discount" ? "-" : "+"}
                    {formatCents(line.amountCents, room.currency)}
                  </span>
                </div>
              ))}
              {summary.globalManualExpensesCents > 0 && (
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">Gastos manuales globales</span>
                  <span className="text-foreground font-mono font-medium">
                    +{formatCents(summary.globalManualExpensesCents, room.currency)}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {summary.discountExcessClampedCents > 0 && (
          <p className="text-amber-700 text-[11px] dark:text-amber-300">
            Nota: los descuentos aplicados superaron en{" "}
            {formatCents(summary.discountExcessClampedCents, room.currency)} el importe bruto de
            este participante; su total queda ajustado a 0,00 {room.currency}.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Provisional Mode Clarification */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-foreground text-base font-bold">
              Balance provisional de la sala
            </h2>
            <Badge variant="outline" className="font-mono text-[11px]">
              Provisional en vivo · Sin pagos ni transferencias
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs">
            Calcula en tiempo real cuánto corresponde asumir a cada participante por productos,
            sobrantes, IVA y conceptos adicionales mientras la sala no se finalice.
          </p>
        </div>

        {detailHref && (
          <Button asChild size="sm" variant="outline">
            <Link href={detailHref}>Vista dedicada</Link>
          </Button>
        )}
      </div>

      {isHost && hiddenDraftTicketsCount > 0 && (
        <Alert>
          <Info className="size-4" aria-hidden="true" />
          <AlertTitle className="text-xs font-semibold">
            {hiddenDraftTicketsCount} ticket(s) en borrador u OCR pendientes de publicar
          </AlertTitle>
          <AlertDescription className="text-xs">
            Los borradores visibles solo para el anfitrión no entran todavía en este balance
            provisional para mantener coherencia con lo que consultan los participantes.
          </AlertDescription>
        </Alert>
      )}

      {balance.diagnostics.length > 0 && (
        <Alert>
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle className="text-xs font-semibold">
            Avisos detectados en el reparto provisional
          </AlertTitle>
          <AlertDescription className="space-y-1 text-xs">
            {balance.diagnostics.map((diag, idx) => (
              <p key={`${diag.code}-${idx}`}>• {diag.message}</p>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {/* KPI Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="border-border bg-secondary/25 rounded-2xl border p-3.5">
          <span className="text-muted-foreground block text-[11px]">Total provisional de sala</span>
          <span className="text-foreground mt-1 block font-mono text-lg font-extrabold">
            {formatCents(balance.roomGrandTotalCents, room.currency)}
          </span>
          <span className="text-muted-foreground mt-0.5 inline-flex items-center gap-1 font-mono text-[10px]">
            {isExactReconciliation ? (
              <>
                <CheckCircle2 className="size-3 text-emerald-600" aria-hidden="true" />
                <span>Cuadre exacto (Δ 0)</span>
              </>
            ) : (
              <span>Desfase: {formatCents(balance.reconciliationDeltaCents, room.currency)}</span>
            )}
          </span>
        </div>

        <div className="border-border bg-card/60 rounded-2xl border p-3.5">
          <span className="text-muted-foreground block text-[11px]">Participantes activos</span>
          <span className="text-foreground mt-1 flex items-center gap-1.5 font-mono text-lg font-bold">
            <Users className="text-primary size-4" aria-hidden="true" />
            <span>{activeParticipantsCount}</span>
          </span>
          <span className="text-muted-foreground mt-0.5 block font-mono text-[10px]">
            Igualitario: todos los activos
          </span>
        </div>

        <div className="border-border bg-card/60 rounded-2xl border p-3.5">
          <span className="text-muted-foreground block text-[11px]">Tickets publicados</span>
          <span className="text-foreground mt-1 block font-mono text-lg font-bold">
            {publishedTicketsCount}
          </span>
          <span className="text-muted-foreground mt-0.5 block font-mono text-[10px]">
            Activos, listos o bloqueados
          </span>
        </div>

        <div className="border-border bg-card/60 rounded-2xl border p-3.5">
          <span className="text-muted-foreground block text-[11px]">Total productos</span>
          <span className="text-foreground mt-1 block font-mono text-lg font-bold">
            {formatCents(balance.itemsTotalCents, room.currency)}
          </span>
          <span className="text-muted-foreground mt-0.5 block font-mono text-[10px]">
            Expl.: {formatCents(balance.explicitItemsTotalCents, room.currency)} · Sobr.:{" "}
            {formatCents(balance.leftoverItemsTotalCents, room.currency)}
          </span>
        </div>

        <div className="border-border bg-card/60 rounded-2xl border p-3.5">
          <span className="text-muted-foreground block text-[11px]">Conceptos adicionales</span>
          <span className="text-foreground mt-1 block font-mono text-lg font-bold">
            {additionalConceptsNetTotalCents >= 0 ? "+" : ""}
            {formatCents(additionalConceptsNetTotalCents, room.currency)}
          </span>
          <span className="text-muted-foreground mt-0.5 block font-mono text-[10px]">
            Imp., desc., propinas y extras
          </span>
        </div>
      </div>

      {/* Current User Highlight */}
      {currentSummary && (
        <div className="border-primary/30 bg-primary-subtle/20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
          <div className="flex items-center gap-3">
            <ParticipantAvatar
              size="default"
              participant={{
                name: currentParticipant.displayName,
                initials: currentParticipant.initials,
                color: currentParticipant.colorToken,
                avatarUrl: currentParticipant.avatarUrl,
              }}
            />
            <div>
              <span className="text-foreground block text-xs font-semibold">
                Tu parte provisional actual ({currentParticipant.displayName})
              </span>
              <span className="text-muted-foreground font-mono text-[11px]">
                Productos: {formatCents(currentSummary.itemsTotalCents, room.currency)} · Impuestos:{" "}
                {formatCents(currentSummary.taxesCents, room.currency)} · Descuentos: -
                {formatCents(currentSummary.discountsCents, room.currency)} · Propinas:{" "}
                {formatCents(currentSummary.tipsCents, room.currency)}
              </span>
            </div>
          </div>
          <div className="text-right">
            <span className="text-muted-foreground block text-[11px]">
              Total que te corresponde
            </span>
            <span className="text-foreground font-mono text-xl font-extrabold">
              {formatCents(currentSummary.totalDueCents, room.currency)}
            </span>
          </div>
        </div>
      )}

      {publishedTicketsCount === 0 && additionalConceptsNetTotalCents === 0 ? (
        <EmptyState
          title="Sin cargos publicados todavía"
          description="Cuando el anfitrión publique al menos un ticket con productos o conceptos adicionales verás aquí el reparto exacto por participante."
          icon={<Scale className="size-5" aria-hidden="true" />}
        />
      ) : (
        <>
          {/* Section 1: Consolidated Global Balance per Participant */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-foreground text-sm font-bold">
                Balance global por participante
              </h3>
              <span className="text-muted-foreground font-mono text-[11px]">
                Suma individual: {formatCents(balance.sumParticipantDueCents, room.currency)}
              </span>
            </div>

            <div className="space-y-2.5">
              {visibleParticipants.map((summary) => {
                const participant = participantMap.get(summary.participantId);
                const isExpanded = Boolean(expandedParticipantIds[summary.participantId]);
                const otherPlusManual = summary.othersCents + summary.manualExpensesCents;

                return (
                  <div
                    key={summary.participantId}
                    className="border-border bg-card/70 space-y-3 rounded-2xl border p-3.5 sm:p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ParticipantAvatar
                          size="sm"
                          participant={{
                            name: summary.displayName,
                            initials: participant?.initials ?? summary.displayName.slice(0, 2),
                            color: participant?.colorToken ?? "teal",
                            avatarUrl: participant?.avatarUrl ?? null,
                          }}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-foreground truncate text-sm font-semibold">
                              {summary.displayName}
                            </span>
                            {renderParticipantTag(participant)}
                          </div>
                          <div className="text-muted-foreground mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[11px]">
                            <span>
                              Prod.: {formatCents(summary.itemsTotalCents, room.currency)}
                            </span>
                            <span>Imp.: {formatCents(summary.taxesCents, room.currency)}</span>
                            {summary.discountsCents > 0 && (
                              <span>
                                Desc.: -{formatCents(summary.discountsCents, room.currency)}
                              </span>
                            )}
                            {summary.tipsCents > 0 && (
                              <span>Prop.: {formatCents(summary.tipsCents, room.currency)}</span>
                            )}
                            {otherPlusManual > 0 && (
                              <span>Otros: {formatCents(otherPlusManual, room.currency)}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <div className="text-left sm:text-right">
                          <span className="text-muted-foreground block text-[10px]">
                            Total individual
                          </span>
                          <span className="text-foreground font-mono text-base font-extrabold">
                            {formatCents(summary.totalDueCents, room.currency)}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => toggleParticipant(summary.participantId)}
                          className="h-8 gap-1 text-xs"
                        >
                          <span>{isExpanded ? "Ocultar" : "Desglose"}</span>
                          {isExpanded ? (
                            <ChevronUp className="size-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="size-3.5" aria-hidden="true" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {isExpanded && renderParticipantDetailBreakdown(summary)}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: Per-Ticket Participant Breakdown */}
          {balance.tickets.length > 0 && (
            <div className="space-y-3 pt-2">
              <h3 className="font-display text-foreground text-sm font-bold">
                Desglose por ticket ({balance.tickets.length})
              </h3>

              <div className="space-y-3">
                {balance.tickets.map((ticketBalance) => {
                  const meta = ticketMetaById[ticketBalance.ticketId];
                  const rows = buildTicketParticipantBreakdownRows({
                    ticketBalance,
                    conceptLinesByTicketAndParticipant: ticketConceptLinesByTicketAndParticipant,
                    participants,
                  });
                  const assignedTicketSum = rows.reduce((acc, row) => acc + row.totalCents, 0);

                  return (
                    <details
                      key={ticketBalance.ticketId}
                      className="border-border bg-card/60 rounded-2xl border p-4"
                      open={balance.tickets.length === 1}
                    >
                      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <ReceiptText className="text-primary size-4" aria-hidden="true" />
                          <span className="font-display text-foreground text-sm font-bold">
                            {ticketBalance.ticketTitle}
                          </span>
                          {meta && (
                            <Badge variant="outline" className="text-[10px]">
                              {meta.pricesIncludeVat ? "IVA incluido" : "Precios sin IVA"}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                          <span className="text-muted-foreground">
                            Prod.: {formatCents(ticketBalance.itemsSubtotalCents, room.currency)}
                          </span>
                          {meta && meta.vatTotalCents > 0 && (
                            <span className="text-muted-foreground">
                              IVA: {formatCents(meta.vatTotalCents, room.currency)}
                            </span>
                          )}
                          <span className="text-foreground font-bold">
                            Total:{" "}
                            {formatCents(ticketBalance.computedGrandTotalCents, room.currency)}
                          </span>
                        </div>
                      </summary>

                      <div className="mt-3 space-y-2 border-t border-border/70 pt-3 text-xs">
                        {rows.length === 0 ? (
                          <p className="text-muted-foreground">
                            Sin participantes asignados ni elegibles en este ticket.
                          </p>
                        ) : (
                          <>
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                                <thead>
                                  <tr className="border-border text-muted-foreground border-b font-mono text-[10px] uppercase">
                                    <th className="py-1.5 pr-3">Participante</th>
                                    <th className="py-1.5 pr-3 text-right">Productos</th>
                                    <th className="py-1.5 pr-3 text-right">IVA</th>
                                    <th className="py-1.5 pr-3 text-right">Imp. extra</th>
                                    <th className="py-1.5 pr-3 text-right">Descuento</th>
                                    <th className="py-1.5 pr-3 text-right">Propina</th>
                                    <th className="py-1.5 pr-3 text-right">Otros</th>
                                    <th className="py-1.5 text-right">Total ticket</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.map((row) => {
                                    const p = participantMap.get(row.participantId);
                                    return (
                                      <tr
                                        key={row.participantId}
                                        className="border-border/50 border-b last:border-b-0"
                                      >
                                        <td className="py-2 pr-3 font-medium">
                                          <span className="inline-flex items-center gap-1.5">
                                            <span>{p?.displayName ?? "Participante"}</span>
                                            {p?.id === currentParticipant.id && (
                                              <Badge
                                                variant="default"
                                                className="px-1 py-0 text-[9px]"
                                              >
                                                Tú
                                              </Badge>
                                            )}
                                          </span>
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                          {formatCents(row.itemsCents, room.currency)}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                          {formatCents(row.vatCents, room.currency)}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                          {formatCents(row.additionalTaxesCents, room.currency)}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                          {row.discountsCents > 0
                                            ? `-${formatCents(row.discountsCents, room.currency)}`
                                            : formatCents(0, room.currency)}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                          {formatCents(row.tipsCents, room.currency)}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                          {formatCents(
                                            row.othersCents + row.manualExpensesCents,
                                            room.currency,
                                          )}
                                        </td>
                                        <td className="py-2 text-right font-mono font-bold">
                                          {formatCents(row.totalCents, room.currency)}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>

                            <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[11px]">
                              <span>
                                Suma participantes: {formatCents(assignedTicketSum, room.currency)}
                              </span>
                              {ticketBalance.declaredTotalCents !== null && (
                                <span>
                                  Total impreso:{" "}
                                  {formatCents(ticketBalance.declaredTotalCents, room.currency)}
                                  {ticketBalance.declaredDiscrepancyCents !== null &&
                                    ticketBalance.declaredDiscrepancyCents !== 0 &&
                                    ` (dif. ${formatCents(ticketBalance.declaredDiscrepancyCents, room.currency)})`}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
