"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  ReceiptText,
  Scale,
} from "lucide-react";
import {
  ComandaStamp,
  ThermalLeader,
  TicketDivider,
  TicketShell,
} from "@/components/brand/ticket-motifs";
import { DataList, DataListItem } from "@/components/shared/data-list";
import { MoneyDisplay } from "@/components/shared/money-display";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { ProgressIndicator } from "@/components/shared/progress-indicator";
import { EmptyState, ErrorState } from "@/components/shared/state-feedback";
import { RoomStatusBadge, StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDemoWorkspace } from "@/features/rooms/context/demo-workspace-context";
import {
  computeRoomBalancePreview,
  formatCents,
  formatQuantity,
  summarizeTicket,
} from "@/features/rooms/services/room-preview";

function BalanceLoadingSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando balance">
      <Skeleton className="h-36 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

export function RoomBalanceView({ roomId }: { roomId: string }) {
  const { uiMode, setUiMode, getRoomById } = useDemoWorkspace();
  const room = getRoomById(roomId);

  const [expandedParticipants, setExpandedParticipants] = useState<Record<string, boolean>>({
    "part-mario": true,
  });
  const [sortBy, setSortBy] = useState<"amount_desc" | "amount_asc" | "name">("amount_desc");

  const balance = useMemo(() => (room ? computeRoomBalancePreview(room) : null), [room]);

  if (uiMode === "loading") {
    return <BalanceLoadingSkeleton />;
  }

  if (uiMode === "error") {
    return (
      <ErrorState
        title="No hemos podido calcular la vista previa del balance"
        description="Este es un estado de error simulado para verificar la recuperación de la pantalla de balance."
        action={
          <Button type="button" onClick={() => setUiMode("normal")}>
            Reintentar cálculo
          </Button>
        }
      />
    );
  }

  if (!room || !balance) {
    return (
      <EmptyState
        title="Sala no disponible en esta sesión"
        description="Vuelve al dashboard o accede a una de las salas de demostración para consultar su balance."
        icon={<Scale className="size-5" aria-hidden="true" />}
        action={
          <>
            <Button asChild>
              <Link href="/rooms/cena-viernes/balance">Ver balance de ejemplo</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/dashboard">Ir al Dashboard</Link>
            </Button>
          </>
        }
      />
    );
  }

  if (uiMode === "empty") {
    return (
      <EmptyState
        title="Todavía no hay consumos registrados"
        description="Marca productos en la sala para generar el desglose por participante, ticket y producto."
        icon={<Scale className="size-5" aria-hidden="true" />}
        action={
          <>
            <Button asChild>
              <Link href={`/rooms/${room.id}`}>Ir a la sala</Link>
            </Button>
            <Button type="button" variant="outline" onClick={() => setUiMode("normal")}>
              Restaurar vista normal
            </Button>
          </>
        }
      />
    );
  }

  const sortedParticipants = [...balance.participants].sort((a, b) => {
    if (sortBy === "amount_asc") return a.totalCents - b.totalCents;
    if (sortBy === "name") return a.participant.name.localeCompare(b.participant.name, "es");
    return b.totalCents - a.totalCents;
  });

  const allExpanded = sortedParticipants.every((p) => expandedParticipants[p.participant.id]);

  const toggleParticipant = (participantId: string) => {
    setExpandedParticipants((prev) => ({
      ...prev,
      [participantId]: !prev[participantId],
    }));
  };

  const toggleAllParticipants = () => {
    const nextState = !allExpanded;
    const mapped: Record<string, boolean> = {};
    for (const p of sortedParticipants) {
      mapped[p.participant.id] = nextState;
    }
    setExpandedParticipants(mapped);
  };

  return (
    <div className="space-y-6">
      {/* Header Balance Sheet */}
      <TicketShell perforatedBottom contentClassName="p-4 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <Link
              href={`/rooms/${room.id}`}
              className="text-primary hover:text-primary-hover inline-flex items-center gap-1.5 font-mono text-xs font-semibold transition-colors"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Volver a la sala</span>
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-foreground text-2xl font-extrabold tracking-tight sm:text-3xl">
                Balance · {room.name}
              </h1>
              <RoomStatusBadge status={room.status} />
            </div>
            <p className="text-muted-foreground text-sm">
              Desglose transparente de cuánto asume cada comensal hasta el último céntimo, sin
              gestión de pagos ni deudas.
            </p>
          </div>

          <Button
            asChild
            variant="outline"
            className="bg-background border-border-strong h-10 shrink-0 gap-1.5"
          >
            <Link href={`/rooms/${room.id}`}>
              <ReceiptText className="size-4" aria-hidden="true" />
              <span>Editar consumos</span>
            </Link>
          </Button>
        </div>

        <TicketDivider />

        {/* Equation Strip */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="bg-ink text-ink-foreground rounded-xl p-3.5">
            <p className="text-ink-foreground/75 font-mono text-[10px] font-semibold uppercase">
              Total de la sala
            </p>
            <span className="tabular-amount mt-1 block font-mono text-xl font-bold">
              {formatCents(balance.roomTotalCents)}
            </span>
            <p className="text-ink-foreground/75 mt-0.5 text-[11px]">
              {room.tickets.length} {room.tickets.length === 1 ? "ticket" : "tickets"} en total
            </p>
          </div>

          <div className="border-border bg-background rounded-xl border p-3.5">
            <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
              Productos asignados
            </p>
            <MoneyDisplay
              cents={balance.assignedItemsSubtotalCents}
              tone="primary"
              className="mt-1 block text-xl"
            />
            <p className="text-muted-foreground mt-0.5 text-[11px]">Base consumida por el grupo</p>
          </div>

          <div className="border-border bg-background rounded-xl border p-3.5">
            <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
              Imp. · Prop. · Dto.
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-1.5 text-xs">
              <MoneyDisplay cents={balance.totalTaxesCents} className="text-sm" />
              <span className="text-muted-foreground font-mono">imp</span>
              <span>·</span>
              <MoneyDisplay cents={balance.totalTipsCents} className="text-sm" />
              <span className="text-muted-foreground font-mono">prop</span>
              <span>·</span>
              <MoneyDisplay
                cents={-balance.totalDiscountsCents}
                signed
                tone="success"
                className="text-sm"
              />
            </div>
            <p className="text-muted-foreground mt-0.5 text-[11px]">
              Reparto proporcional al consumo
            </p>
          </div>

          <div className="border-border bg-background rounded-xl border p-3.5">
            <div className="flex items-center gap-1">
              <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                Ajustes de céntimos
              </p>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Explicación de ajuste de céntimos"
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Info className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  Cuando un impuesto, propina o descuento no es divisible exactamente entre
                  céntimos, el redondeo de ±0,01 € se muestra explícitamente para cuadrar el total.
                </TooltipContent>
              </Tooltip>
            </div>
            <MoneyDisplay
              cents={balance.totalCentAdjustmentsCents}
              className="mt-1 block text-xl"
            />
            <p className="text-muted-foreground mt-0.5 text-[11px]">
              Diferencia acumulada por redondeo
            </p>
          </div>
        </div>
      </TicketShell>

      {/* Unassigned items warning */}
      {balance.unassignedItemsCents > 0 && (
        <Alert className="border-warning-border bg-warning-surface text-warning-foreground">
          <AlertTriangle className="text-warning size-4" />
          <AlertTitle className="text-sm font-semibold">
            Quedan{" "}
            <MoneyDisplay
              cents={balance.unassignedItemsCents}
              tone="warning"
              className="font-bold"
            />{" "}
            en productos sin asignar
          </AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Los importes individuales mostrados corresponden únicamente a las unidades ya
              asignadas en la sala.
            </span>
            <Button asChild size="xs" variant="outline" className="bg-card">
              <Link href={`/rooms/${room.id}`}>Completar asignación</Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Breakdown Tabs */}
      <Tabs defaultValue="participantes" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="bg-secondary/85 h-auto p-1">
            <TabsTrigger
              value="participantes"
              className="data-[state=active]:bg-card px-4 py-1.5 font-mono text-xs sm:text-sm"
            >
              Por participante ({sortedParticipants.length})
            </TabsTrigger>
            <TabsTrigger
              value="tickets"
              className="data-[state=active]:bg-card px-4 py-1.5 font-mono text-xs sm:text-sm"
            >
              Por ticket ({room.tickets.length})
            </TabsTrigger>
          </TabsList>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={sortBy}
              onValueChange={(value) => setSortBy(value as "amount_desc" | "amount_asc" | "name")}
            >
              <SelectTrigger aria-label="Ordenar participantes" size="sm" className="bg-card w-52">
                <SelectValue placeholder="Ordenar por" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="amount_desc">Mayor importe primero</SelectItem>
                <SelectItem value="amount_asc">Menor importe primero</SelectItem>
                <SelectItem value="name">Nombre (A–Z)</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleAllParticipants}
              className="text-muted-foreground hover:text-foreground font-mono text-xs"
            >
              {allExpanded ? "Contraer todos" : "Expandir todos"}
            </Button>
          </div>
        </div>

        {/* Tab 1: Global Balance & Detailed Breakdown per Participant */}
        <TabsContent value="participantes" className="space-y-4">
          <DataList className="divide-dashed shadow-[var(--shadow-paper)]">
            {sortedParticipants.map((entry) => {
              const isExpanded = Boolean(expandedParticipants[entry.participant.id]);
              const sharePercent =
                balance.roomTotalCents > 0
                  ? Math.round((entry.totalCents / balance.roomTotalCents) * 100)
                  : 0;

              return (
                <DataListItem key={entry.participant.id} className="p-0">
                  <button
                    type="button"
                    onClick={() => toggleParticipant(entry.participant.id)}
                    aria-expanded={isExpanded}
                    className="hover:bg-secondary/35 flex w-full cursor-pointer flex-col gap-3 p-4 text-left transition-colors sm:p-5"
                  >
                    <div className="flex w-full items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <ParticipantAvatar
                          participant={entry.participant}
                          size="lg"
                          showFinishedBadge
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-foreground truncate text-lg font-bold">
                              {entry.participant.name}
                            </span>
                            {entry.participant.isFinished ? (
                              <StatusBadge tone="success" label="Terminado" mono />
                            ) : (
                              <StatusBadge tone="warning" label="Marcando" mono />
                            )}
                          </div>
                          <p className="text-muted-foreground mt-0.5 font-mono text-xs">
                            {entry.ticketBreakdown.length}{" "}
                            {entry.ticketBreakdown.length === 1 ? "ticket" : "tickets"} ·{" "}
                            {sharePercent}% del total de la mesa
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5">
                        <div className="text-right">
                          <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                            Importe total
                          </p>
                          <MoneyDisplay
                            cents={entry.totalCents}
                            tone={entry.participant.isCurrentUser ? "primary" : "default"}
                            className="text-xl sm:text-2xl"
                          />
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="text-muted-foreground size-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown
                            className="text-muted-foreground size-4"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
                      <span className="text-muted-foreground">
                        Productos: <MoneyDisplay cents={entry.itemsCents} className="text-xs" />
                      </span>
                      <span className="text-muted-foreground">
                        Impuestos: <MoneyDisplay cents={entry.taxCents} className="text-xs" />
                      </span>
                      <span className="text-muted-foreground">
                        Descuentos:{" "}
                        <MoneyDisplay
                          cents={-entry.discountCents}
                          signed
                          tone={entry.discountCents > 0 ? "success" : "muted"}
                          className="text-xs"
                        />
                      </span>
                      <span className="text-muted-foreground">
                        Propinas: <MoneyDisplay cents={entry.tipCents} className="text-xs" />
                      </span>
                      <span className="text-muted-foreground">
                        Ajuste cént.:{" "}
                        <MoneyDisplay
                          cents={entry.centAdjustmentCents}
                          signed
                          tone={entry.centAdjustmentCents === 0 ? "muted" : "primary"}
                          className="text-xs"
                        />
                      </span>
                    </div>

                    <ProgressIndicator
                      value={sharePercent}
                      tone={entry.participant.isCurrentUser ? "primary" : "success"}
                    />
                  </button>

                  {/* Expanded Breakdown: Ticket Stubs with Dotted Leaders */}
                  {isExpanded && (
                    <div className="animate-drawer-in border-border bg-secondary/45 space-y-3 border-t border-dashed p-4 sm:p-5">
                      {entry.ticketBreakdown.length === 0 ? (
                        <p className="text-muted-foreground text-sm">
                          Este participante aún no tiene productos asignados en ningún ticket.
                        </p>
                      ) : (
                        entry.ticketBreakdown.map((tBreakdown) => (
                          <TicketShell
                            key={tBreakdown.ticketId}
                            perforatedBottom
                            contentClassName="p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-display text-foreground text-base font-bold">
                                  {tBreakdown.ticketTitle}
                                </p>
                                <p className="text-muted-foreground font-mono text-[11px]">
                                  {tBreakdown.merchant}
                                </p>
                              </div>
                              <MoneyDisplay
                                cents={tBreakdown.totalCents}
                                tone="primary"
                                className="text-base"
                              />
                            </div>

                            <TicketDivider notchBgClass="bg-secondary/45" />

                            <div className="space-y-2.5">
                              {tBreakdown.products.map((prod) => (
                                <ThermalLeader
                                  key={prod.productId}
                                  label={`${formatQuantity(prod.quantityConsumed)}× ${prod.productName}`}
                                  value={formatCents(prod.subtotalCents)}
                                  sublabel={`${formatCents(prod.unitPriceCents)} / ud`}
                                />
                              ))}
                            </div>

                            <TicketDivider notchBgClass="bg-secondary/45" />

                            <div className="space-y-1.5">
                              <ThermalLeader
                                label="Impuestos proporcionales"
                                value={formatCents(tBreakdown.taxCents)}
                              />
                              <ThermalLeader
                                label="Descuentos aplicados"
                                value={
                                  tBreakdown.discountCents > 0
                                    ? `-${formatCents(tBreakdown.discountCents)}`
                                    : formatCents(0)
                                }
                              />
                              <ThermalLeader
                                label="Propinas proporcionales"
                                value={formatCents(tBreakdown.tipCents)}
                              />
                              <ThermalLeader
                                label="Ajuste de céntimos"
                                value={
                                  tBreakdown.centAdjustmentCents > 0
                                    ? `+${formatCents(tBreakdown.centAdjustmentCents)}`
                                    : formatCents(tBreakdown.centAdjustmentCents)
                                }
                                highlight={tBreakdown.centAdjustmentCents !== 0}
                              />
                            </div>
                          </TicketShell>
                        ))
                      )}
                    </div>
                  )}
                </DataListItem>
              );
            })}
          </DataList>
        </TabsContent>

        {/* Tab 2: Breakdown by Ticket */}
        <TabsContent value="tickets" className="space-y-4">
          {room.tickets.map((ticket, index) => {
            const tSummary = summarizeTicket(ticket);
            const ticketParticipants = sortedParticipants
              .map((entry) => ({
                participant: entry.participant,
                breakdown: entry.ticketBreakdown.find((b) => b.ticketId === ticket.id),
              }))
              .filter((item) => Boolean(item.breakdown));

            return (
              <TicketShell
                key={ticket.id}
                perforatedTop
                perforatedBottom
                contentClassName="p-4 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ComandaStamp label={`TKT-0${index + 1}`} tone="ink" />
                      <span className="text-muted-foreground font-mono text-xs">
                        {ticket.dateLabel}
                      </span>
                    </div>
                    <h2 className="font-display text-foreground text-xl font-bold">
                      {ticket.title}
                    </h2>
                    <p className="text-muted-foreground text-xs">{ticket.merchant}</p>
                  </div>

                  <div className="text-right">
                    <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                      Total ticket
                    </p>
                    <MoneyDisplay cents={tSummary.ticketGrandTotalCents} className="text-xl" />
                  </div>
                </div>

                <TicketDivider />

                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground font-mono text-[11px] block">
                      Subtotal productos
                    </span>
                    <MoneyDisplay cents={tSummary.itemsSubtotalCents} className="text-sm" />
                  </div>
                  <div>
                    <span className="text-muted-foreground font-mono text-[11px] block">
                      {ticket.taxLabel}
                    </span>
                    <MoneyDisplay cents={tSummary.taxCents} className="text-sm" />
                  </div>
                  <div>
                    <span className="text-muted-foreground font-mono text-[11px] block">
                      {ticket.discountLabel ?? "Descuentos"}
                    </span>
                    <MoneyDisplay
                      cents={-tSummary.discountCents}
                      signed
                      tone={tSummary.discountCents > 0 ? "success" : "muted"}
                      className="text-sm"
                    />
                  </div>
                  <div>
                    <span className="text-muted-foreground font-mono text-[11px] block">
                      Propina
                    </span>
                    <MoneyDisplay cents={tSummary.tipCents} className="text-sm" />
                  </div>
                </div>

                <TicketDivider />

                <div className="divide-border divide-y divide-dashed">
                  {ticketParticipants.length === 0 ? (
                    <p className="text-muted-foreground py-3 text-sm">
                      Ningún participante tiene productos marcados en este ticket todavía.
                    </p>
                  ) : (
                    ticketParticipants.map(({ participant, breakdown }) => {
                      if (!breakdown) return null;
                      return (
                        <div
                          key={participant.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex items-center gap-2.5">
                            <ParticipantAvatar
                              participant={participant}
                              size="sm"
                              showFinishedBadge
                            />
                            <div>
                              <p className="text-foreground flex items-center gap-1.5 text-sm font-semibold">
                                <span>{participant.name}</span>
                                {participant.isFinished && (
                                  <Check className="text-success size-3.5" aria-hidden="true" />
                                )}
                              </p>
                              <p className="text-muted-foreground font-mono text-[11px]">
                                {breakdown.products.length}{" "}
                                {breakdown.products.length === 1 ? "producto" : "productos"} ·
                                Ajuste cént.{" "}
                                <MoneyDisplay
                                  cents={breakdown.centAdjustmentCents}
                                  signed
                                  tone="muted"
                                  className="text-[11px]"
                                />
                              </p>
                            </div>
                          </div>

                          <MoneyDisplay
                            cents={breakdown.totalCents}
                            tone={participant.isCurrentUser ? "primary" : "default"}
                            className="text-base"
                          />
                        </div>
                      );
                    })
                  )}
                </div>
              </TicketShell>
            );
          })}
        </TabsContent>
      </Tabs>

      {/* Bottom clarity note */}
      <div className="border-border bg-secondary/65 text-muted-foreground flex items-start gap-2.5 rounded-xl border border-dashed p-3.5 text-xs">
        <Info className="text-ink mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          <strong className="text-foreground">Vista previa de cálculo (prototipo):</strong> los
          importes mostrados son simulaciones calculadas en cliente sobre los datos locales de esta
          sesión. El motor definitivo de reparto y persistencia se implementará en fases
          posteriores.
        </p>
      </div>
    </div>
  );
}
