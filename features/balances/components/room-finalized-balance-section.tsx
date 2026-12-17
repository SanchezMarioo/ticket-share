"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  ReceiptText,
  Scale,
  ShieldCheck,
  Users,
} from "lucide-react";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { EmptyState } from "@/components/shared/state-feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  FinalizedParticipantSnapshot,
  FinalizedRoomBalanceData,
} from "@/features/balances/types/snapshot";
import type { RoomDetailRecord, RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { formatCents, formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface RoomFinalizedBalanceSectionProps {
  room: RoomDetailRecord;
  currentParticipant: RoomParticipantSummary;
  finalizedBalance: FinalizedRoomBalanceData;
}

const KIND_BADGE: Record<RoomParticipantSummary["participantKind"], string | null> = {
  registered: null,
  guest: "Invitado",
  managed: "Administrado",
};

const METHOD_LABEL: Record<"proportional" | "equal" | "manual", string> = {
  proportional: "Proporcional",
  equal: "Igualitario",
  manual: "Manual",
};

function formatClosedDate(iso: string): string {
  return new Date(iso).toLocaleString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function RoomFinalizedBalanceSection({
  room,
  currentParticipant,
  finalizedBalance,
}: RoomFinalizedBalanceSectionProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => ({
    [currentParticipant.id]: true,
  }));

  function toggleParticipant(participantId: string) {
    setExpandedIds((prev) => ({
      ...prev,
      [participantId]: !prev[participantId],
    }));
  }

  const currentSummary =
    finalizedBalance.participants.find((p) => p.participantId === currentParticipant.id) ?? null;

  const isExactReconciliation = finalizedBalance.reconciliationDeltaCents === 0;

  function renderParticipantDetails(entry: FinalizedParticipantSnapshot) {
    const itemsTotal = entry.explicitItemsCents + entry.leftoverItemsCents;
    const netSurplusConceptDelta = entry.taxesCents + entry.tipsCents + entry.othersCents;

    return (
      <div className="border-border bg-secondary/25 mt-3 space-y-3 rounded-xl border p-3.5 text-xs">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <div className="border-border bg-background/80 rounded-lg border p-2">
            <span className="text-muted-foreground block text-[10px]">Productos</span>
            <span className="text-foreground font-mono font-semibold">
              {formatCents(itemsTotal, finalizedBalance.currency)}
            </span>
          </div>
          <div className="border-border bg-background/80 rounded-lg border p-2">
            <span className="text-muted-foreground block text-[10px]">Sobrante auto.</span>
            <span className="text-foreground font-mono font-semibold">
              {formatCents(entry.leftoverItemsCents, finalizedBalance.currency)}
            </span>
          </div>
          <div className="border-border bg-background/80 rounded-lg border p-2">
            <span className="text-muted-foreground block text-[10px]">Impuestos / IVA</span>
            <span className="text-foreground font-mono font-semibold">
              {formatCents(entry.taxesCents, finalizedBalance.currency)}
            </span>
          </div>
          <div className="border-border bg-background/80 rounded-lg border p-2">
            <span className="text-muted-foreground block text-[10px]">Descuentos</span>
            <span className="text-emerald-700 font-mono font-semibold dark:text-emerald-400">
              -{formatCents(entry.discountsCents, finalizedBalance.currency)}
            </span>
          </div>
          <div className="border-border bg-background/80 rounded-lg border p-2">
            <span className="text-muted-foreground block text-[10px]">Propinas / Otros</span>
            <span className="text-foreground font-mono font-semibold">
              {formatCents(entry.tipsCents + entry.othersCents, finalizedBalance.currency)}
            </span>
          </div>
          <div className="border-border bg-background/80 rounded-lg border p-2">
            <span className="text-muted-foreground block text-[10px]">Total definitivo</span>
            <span className="text-primary font-mono font-bold">
              {formatCents(entry.totalDueCents, finalizedBalance.currency)}
            </span>
          </div>
        </div>

        {/* Frozen item breakdown from snapshot payload */}
        {entry.itemLines.length > 0 && (
          <div className="border-border bg-background/85 space-y-2 rounded-lg border p-3">
            <span className="font-display text-foreground block text-xs font-bold">
              Productos y sobrantes congelados en snapshot
            </span>
            <div className="space-y-1.5">
              {entry.itemLines.map((line) => (
                <div
                  key={`${entry.participantId}-${line.itemId}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="text-foreground font-medium">{line.itemName}</span>
                    <span className="text-muted-foreground"> · {line.ticketTitle}</span>
                    <div className="text-muted-foreground flex flex-wrap gap-2 font-mono text-[10px]">
                      {line.explicitQuantity > 0 && (
                        <span>
                          Consumo: {formatQuantity(line.explicitQuantity)} (
                          {formatCents(line.explicitCents, finalizedBalance.currency)})
                        </span>
                      )}
                      {line.leftoverCents > 0 && (
                        <span>
                          Sobrante: {formatCents(line.leftoverCents, finalizedBalance.currency)}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-foreground font-mono font-semibold">
                    {formatCents(line.totalCents, finalizedBalance.currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Frozen concepts & manual lines */}
        {(entry.conceptLines.length > 0 || entry.manualLines.length > 0) && (
          <div className="border-border bg-background/85 space-y-2 rounded-lg border p-3">
            <span className="font-display text-foreground block text-xs font-bold">
              Impuestos, descuentos, propinas y extras congelados
            </span>
            <div className="space-y-1">
              {entry.conceptLines.map((line) => (
                <div
                  key={`${entry.participantId}-${line.conceptId}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <span className="text-muted-foreground">
                    {line.isVat
                      ? `Parte del IVA (${line.label})`
                      : line.conceptType === "tax"
                        ? `Impuesto adicional (${line.label})`
                        : line.label}{" "}
                    <span className="font-mono text-[10px]">
                      · {METHOD_LABEL[line.distributionMethod]} ·{" "}
                      {line.ticketId ? "Ticket" : "Sala"}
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
                    {formatCents(line.amountCents, finalizedBalance.currency)}
                  </span>
                </div>
              ))}

              {entry.manualLines.map((line) => (
                <div
                  key={`${entry.participantId}-m-${line.expenseId}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <span className="text-muted-foreground">Gasto manual: {line.concept}</span>
                  <span className="text-foreground font-mono font-medium">
                    +{formatCents(line.amountCents, finalizedBalance.currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {netSurplusConceptDelta === 0 &&
          entry.itemLines.length === 0 &&
          entry.totalDueCents === 0 && (
            <p className="text-muted-foreground text-[11px]">
              Este participante cerró con 0,00 {finalizedBalance.currency} asignados en el snapshot.
            </p>
          )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Immutable Clarification */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-foreground flex items-center gap-2 text-base font-bold">
              <ShieldCheck className="text-primary size-4" aria-hidden="true" />
              <span>Balance definitivo e historial</span>
            </h2>
            <Badge className="gap-1 font-mono text-[11px]">
              <Lock className="size-3" aria-hidden="true" />
              <span>Snapshot inmutable v{finalizedBalance.snapshotVersion}</span>
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs">
            Cerrado el {formatClosedDate(finalizedBalance.createdAt)}. Importes leídos directamente
            desde los snapshots históricos persistidos (solo lectura, sin pagos ni transferencias).
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="border-border bg-card rounded-2xl border p-3.5">
          <span className="text-muted-foreground font-mono text-[11px] uppercase">
            Total definitivo
          </span>
          <p className="font-display text-foreground mt-1 text-xl font-extrabold">
            {formatCents(finalizedBalance.roomGrandTotalCents, finalizedBalance.currency)}
          </p>
          <p className="text-muted-foreground mt-0.5 flex items-center gap-1 font-mono text-[11px]">
            {isExactReconciliation ? (
              <>
                <CheckCircle2 className="text-emerald-600 size-3.5" aria-hidden="true" />
                <span>Cuadre exacto (Δ 0)</span>
              </>
            ) : (
              <>
                <Scale className="size-3.5" aria-hidden="true" />
                <span>Δ {finalizedBalance.reconciliationDeltaCents}</span>
              </>
            )}
          </p>
        </div>

        <div className="border-border bg-card rounded-2xl border p-3.5">
          <span className="text-muted-foreground font-mono text-[11px] uppercase">
            Productos congelados
          </span>
          <p className="font-display text-foreground mt-1 text-xl font-extrabold">
            {formatCents(finalizedBalance.itemsTotalCents, finalizedBalance.currency)}
          </p>
          <span className="text-muted-foreground mt-0.5 block font-mono text-[11px]">
            {finalizedBalance.tickets.length} ticket(s) incluidos
          </span>
        </div>

        <div className="border-border bg-card rounded-2xl border p-3.5">
          <span className="text-muted-foreground font-mono text-[11px] uppercase">
            Impuestos / Descuentos
          </span>
          <p className="font-display text-foreground mt-1 text-xl font-extrabold">
            +{formatCents(finalizedBalance.taxesTotalCents, finalizedBalance.currency)}
          </p>
          <span className="text-emerald-700 mt-0.5 block font-mono text-[11px] dark:text-emerald-400">
            Dto: -{formatCents(finalizedBalance.discountsTotalCents, finalizedBalance.currency)}
          </span>
        </div>

        <div className="border-border bg-card rounded-2xl border p-3.5">
          <span className="text-muted-foreground font-mono text-[11px] uppercase">
            Propinas / Otros
          </span>
          <p className="font-display text-foreground mt-1 text-xl font-extrabold">
            {formatCents(
              finalizedBalance.tipsTotalCents +
                finalizedBalance.othersTotalCents +
                finalizedBalance.manualExpensesTotalCents,
              finalizedBalance.currency,
            )}
          </p>
          <span className="text-muted-foreground mt-0.5 block font-mono text-[11px]">
            {finalizedBalance.participants.length} participante(s)
          </span>
        </div>
      </div>

      {/* Current User Final Highlight */}
      {currentSummary && (
        <div className="border-primary/30 bg-primary-subtle/20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
          <div className="flex items-center gap-3">
            <ParticipantAvatar
              size="default"
              participant={{
                name: currentSummary.displayName,
                initials: currentParticipant.initials,
                color: currentSummary.colorToken,
                avatarUrl: currentParticipant.avatarUrl,
              }}
            />
            <div>
              <span className="text-foreground block text-xs font-semibold">
                Tu total definitivo ({currentSummary.displayName})
              </span>
              <span className="text-muted-foreground text-[11px]">
                Productos{" "}
                {formatCents(
                  currentSummary.explicitItemsCents + currentSummary.leftoverItemsCents,
                  finalizedBalance.currency,
                )}{" "}
                · Impuestos {formatCents(currentSummary.taxesCents, finalizedBalance.currency)} ·
                Descuentos -{formatCents(currentSummary.discountsCents, finalizedBalance.currency)}
              </span>
            </div>
          </div>
          <span className="font-display text-primary text-2xl font-extrabold">
            {formatCents(currentSummary.totalDueCents, finalizedBalance.currency)}
          </span>
        </div>
      )}

      {/* Participant Historical Snapshots List */}
      {finalizedBalance.participants.length === 0 ? (
        <EmptyState
          title="Sin participantes en el snapshot"
          description="No se registraron participantes en el snapshot de esta sala."
          icon={<Users className="size-5" aria-hidden="true" />}
        />
      ) : (
        <div className="space-y-3">
          <h3 className="font-display text-foreground text-sm font-bold">
            Historial definitivo por participante ({finalizedBalance.participants.length})
          </h3>

          <div className="space-y-2.5">
            {finalizedBalance.participants.map((entry) => {
              const isExpanded = Boolean(expandedIds[entry.participantId]);
              const kindBadge = KIND_BADGE[entry.participantKind];

              return (
                <div
                  key={entry.id}
                  className={cn(
                    "border-border bg-card/80 rounded-2xl border p-4 transition-colors",
                    entry.participantId === currentParticipant.id && "border-primary/40",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <ParticipantAvatar
                        size="sm"
                        participant={{
                          name: entry.displayName,
                          initials: entry.displayName.slice(0, 2).toUpperCase(),
                          color: entry.colorToken,
                          avatarUrl:
                            entry.participantId === currentParticipant.id
                              ? currentParticipant.avatarUrl
                              : null,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-foreground truncate text-sm font-semibold">
                            {entry.displayName}
                          </span>
                          {entry.participantId === currentParticipant.id && (
                            <Badge variant="secondary" className="text-[10px]">
                              Tú
                            </Badge>
                          )}
                          {entry.participantRole === "host" && (
                            <Badge variant="outline" className="text-[10px]">
                              Anfitrión
                            </Badge>
                          )}
                          {kindBadge && (
                            <Badge variant="outline" className="text-[10px]">
                              {kindBadge}
                            </Badge>
                          )}
                          {entry.participantStatus !== "active" && (
                            <Badge variant="outline" className="text-[10px]">
                              {entry.participantStatus === "left" ? "Abandonó" : "Expulsado"}
                            </Badge>
                          )}
                        </div>
                        <p className="text-muted-foreground font-mono text-[11px]">
                          Prod:{" "}
                          {formatCents(
                            entry.explicitItemsCents + entry.leftoverItemsCents,
                            finalizedBalance.currency,
                          )}{" "}
                          · Imp: {formatCents(entry.taxesCents, finalizedBalance.currency)} · Dto: -
                          {formatCents(entry.discountsCents, finalizedBalance.currency)} · Prop/Ext:{" "}
                          {formatCents(
                            entry.tipsCents + entry.othersCents + entry.manualExpensesCents,
                            finalizedBalance.currency,
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-display text-foreground text-base font-bold sm:text-lg">
                        {formatCents(entry.totalDueCents, finalizedBalance.currency)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleParticipant(entry.participantId)}
                        aria-expanded={isExpanded}
                        className="h-8 gap-1 px-2 text-xs"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="size-3.5" aria-hidden="true" />
                            <span>Ocultar</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="size-3.5" aria-hidden="true" />
                            <span>Desglose</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {isExpanded && renderParticipantDetails(entry)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Frozen Tickets & Concepts Summary from snapshot_details */}
      {(finalizedBalance.tickets.length > 0 || finalizedBalance.concepts.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="border-border bg-card/60 space-y-2.5 rounded-2xl border p-4">
            <h4 className="font-display text-foreground flex items-center gap-1.5 text-xs font-bold">
              <ReceiptText className="text-primary size-3.5" aria-hidden="true" />
              <span>Tickets incluidos ({finalizedBalance.tickets.length})</span>
            </h4>
            {finalizedBalance.tickets.length === 0 ? (
              <p className="text-muted-foreground text-xs">Sin tickets registrados.</p>
            ) : (
              <div className="space-y-1.5">
                {finalizedBalance.tickets.map((t) => (
                  <div
                    key={t.ticketId}
                    className="border-border bg-background/70 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="text-foreground block truncate font-medium">{t.title}</span>
                      <span className="text-muted-foreground font-mono text-[10px]">
                        {t.pricesIncludeVat ? "IVA incluido" : "Precios sin IVA"}
                      </span>
                    </div>
                    <span className="font-mono font-semibold">
                      {formatCents(t.itemsSubtotalCents, finalizedBalance.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-border bg-card/60 space-y-2.5 rounded-2xl border p-4">
            <h4 className="font-display text-foreground text-xs font-bold">
              Conceptos aplicados ({finalizedBalance.concepts.length})
            </h4>
            {finalizedBalance.concepts.length === 0 ? (
              <p className="text-muted-foreground text-xs">Sin conceptos adicionales.</p>
            ) : (
              <div className="space-y-1.5">
                {finalizedBalance.concepts.map((c) => (
                  <div
                    key={c.conceptId}
                    className="border-border bg-background/70 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="text-foreground block truncate font-medium">{c.label}</span>
                      <span className="text-muted-foreground font-mono text-[10px]">
                        {METHOD_LABEL[c.distributionMethod]} · {c.ticketId ? "Ticket" : "Sala"}
                      </span>
                    </div>
                    <span
                      className={cn(
                        "font-mono font-semibold",
                        c.conceptType === "discount"
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-foreground",
                      )}
                    >
                      {c.conceptType === "discount" ? "-" : ""}
                      {formatCents(c.amountCents, finalizedBalance.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <p className="text-muted-foreground text-[11px]">
        Nota: Sala cerrada {room.roomCode}. Este snapshot histórico no gestiona pagos, cobros ni
        liquidaciones pendientes entre participantes.
      </p>
    </div>
  );
}
