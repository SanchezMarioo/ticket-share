"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Clock, KeyRound, Plus, ReceiptText, Scale, Search } from "lucide-react";
import {
  ComandaStamp,
  ThermalLeader,
  TicketDivider,
  TicketShell,
} from "@/components/brand/ticket-motifs";
import { DataList, DataListItem } from "@/components/shared/data-list";
import { JoinRoomDialog } from "@/components/shared/join-room-dialog";
import { MoneyDisplay } from "@/components/shared/money-display";
import { ParticipantAvatarGroup } from "@/components/shared/participant-avatar";
import { ProgressIndicator } from "@/components/shared/progress-indicator";
import { EmptyState, ErrorState } from "@/components/shared/state-feedback";
import { RoomStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  MOCK_PERSONAL_STATS,
  MOCK_RECENT_ACTIVITY,
} from "@/features/dashboard/fixtures/mock-dashboard";
import { useDemoWorkspace } from "@/features/rooms/context/demo-workspace-context";
import {
  computeRoomBalancePreview,
  formatQuantity,
  summarizeRoom,
} from "@/features/rooms/services/room-preview";
import type { RoomStatus } from "@/features/rooms/types/demo-room";

type StatusFilter = "todas" | RoomStatus;

function DashboardLoadingSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando resumen de salas">
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
          <div className="flex gap-2 pt-2">
            <Skeleton className="h-10 w-32" />
            <Skeleton className="h-10 w-32" />
          </div>
        </div>
        <Skeleton className="h-48 w-full rounded-xl lg:col-span-5" />
      </div>
      <div className="border-border bg-card divide-border divide-y rounded-xl border">
        {[1, 2, 3].map((idx) => (
          <div key={idx} className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-5 w-20 rounded-md" />
            </div>
            <Skeleton className="h-3 w-72 max-w-full" />
            <Skeleton className="h-2 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardView() {
  const { user, rooms, uiMode, setUiMode } = useDemoWorkspace();
  const [joinOpen, setJoinOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("todas");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredRooms = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return rooms.filter((room) => {
      const matchesStatus = statusFilter === "todas" || room.status === statusFilter;
      const matchesQuery =
        !query ||
        room.name.toLowerCase().includes(query) ||
        room.code.toLowerCase().includes(query) ||
        room.description.toLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    });
  }, [rooms, statusFilter, searchQuery]);

  const activeRoomsCount = rooms.filter((room) => room.status !== "completada").length;

  const statsToRender = useMemo(() => {
    return MOCK_PERSONAL_STATS.map((stat) => {
      if (stat.id === "stat-active-rooms") {
        return {
          ...stat,
          value: `${activeRoomsCount} ${activeRoomsCount === 1 ? "activa" : "activas"}`,
        };
      }
      return stat;
    });
  }, [activeRoomsCount]);

  return (
    <div className="space-y-8">
      {/* Asymmetric Top Band: Greeting + Single Summary Ticket Ledger */}
      <section
        id="estadisticas"
        aria-labelledby="dashboard-greeting"
        className="grid scroll-mt-20 gap-6 lg:grid-cols-12 lg:items-center"
      >
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <ComandaStamp label="Mesa de control" tone="ink" />
            <span className="text-muted-foreground font-mono text-xs">
              Sesión simulada · {rooms.length} salas
            </span>
          </div>

          <h1
            id="dashboard-greeting"
            className="font-display text-foreground text-3xl font-extrabold tracking-tight sm:text-4xl"
          >
            Hola, {user.name.split(" ")[0]}
          </h1>

          <p className="text-muted-foreground max-w-xl text-sm leading-relaxed sm:text-base">
            Tienes{" "}
            <strong className="text-foreground font-semibold">
              {activeRoomsCount} {activeRoomsCount === 1 ? "mesa abierta" : "mesas abiertas"}
            </strong>{" "}
            para marcar consumos y comprobar exactamente cuánto corresponde asumir en cada ticket.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setJoinOpen(true)}
              className="bg-card border-border-strong h-11 flex-1 gap-2 sm:flex-none"
            >
              <KeyRound className="size-4" aria-hidden="true" />
              <span>Unirse con código</span>
            </Button>
            <Button asChild className="h-11 flex-1 gap-2 font-semibold sm:flex-none">
              <Link href="/rooms/new">
                <Plus className="size-4" aria-hidden="true" />
                <span>Crear sala</span>
              </Link>
            </Button>
          </div>
        </div>

        {/* Summary Receipt Slip instead of 4 identical KPI boxes */}
        <div className="lg:col-span-5">
          <TicketShell perforatedBottom contentClassName="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold tracking-wider uppercase">
                Resumen personal · Mes actual
              </span>
              <ComandaStamp label="CUADRE DEMO" tone="primary" />
            </div>

            <TicketDivider />

            <div className="space-y-2.5">
              {statsToRender.map((stat, idx) => (
                <ThermalLeader
                  key={stat.id}
                  label={stat.label}
                  value={stat.value}
                  sublabel={idx === 0 ? stat.helper : undefined}
                  highlight={stat.tone === "primary"}
                />
              ))}
            </div>
          </TicketShell>
        </div>
      </section>

      {uiMode === "loading" && <DashboardLoadingSkeleton />}

      {uiMode === "error" && (
        <ErrorState
          title="No hemos podido cargar tus salas"
          description="Este es un estado de error simulado para verificar la recuperación visual de la interfaz."
          action={
            <Button type="button" onClick={() => setUiMode("normal")}>
              Reintentar carga
            </Button>
          }
        />
      )}

      {uiMode === "empty" && (
        <EmptyState
          title="Aún no participas en ninguna sala"
          description="Crea tu primera sala para subir un ticket o únete con el código que te haya compartido tu grupo."
          action={
            <>
              <Button asChild>
                <Link href="/rooms/new" className="gap-1.5">
                  <Plus className="size-4" aria-hidden="true" />
                  <span>Crear primera sala</span>
                </Link>
              </Button>
              <Button type="button" variant="outline" onClick={() => setUiMode("normal")}>
                Restaurar salas demo
              </Button>
            </>
          }
        />
      )}

      {uiMode === "normal" && (
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Recent Rooms */}
          <section
            id="salas-recientes"
            aria-labelledby="rooms-heading"
            className="min-w-0 space-y-4 lg:col-span-8"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-baseline gap-2.5">
                <h2 id="rooms-heading" className="font-display text-foreground text-xl font-bold">
                  Salas recientes
                </h2>
                <span className="text-muted-foreground font-mono text-xs">({rooms.length})</span>
              </div>

              <div className="relative w-full sm:w-56">
                <Search
                  className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                  aria-hidden="true"
                />
                <Input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Buscar mesa o código..."
                  className="bg-card h-9 pl-9 text-sm"
                />
              </div>
            </div>

            <Tabs
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as StatusFilter)}
            >
              <TabsList className="h-auto w-full flex-wrap justify-start gap-1.5 bg-transparent p-0">
                <TabsTrigger
                  value="todas"
                  className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                >
                  Todas ({rooms.length})
                </TabsTrigger>
                <TabsTrigger
                  value="en_curso"
                  className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                >
                  En curso
                </TabsTrigger>
                <TabsTrigger
                  value="pendiente_revision"
                  className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                >
                  Pendientes
                </TabsTrigger>
                <TabsTrigger
                  value="completada"
                  className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                >
                  Completadas
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {filteredRooms.length === 0 ? (
              <EmptyState
                title="Ninguna sala coincide con el filtro"
                description="Prueba limpiando el texto de búsqueda o cambiando el estado seleccionado."
                icon={<ReceiptText className="size-5" aria-hidden="true" />}
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setStatusFilter("todas");
                      setSearchQuery("");
                    }}
                  >
                    Ver todas las salas
                  </Button>
                }
              />
            ) : (
              <DataList className="divide-dashed shadow-[var(--shadow-subtle)]">
                {filteredRooms.map((room, index) => {
                  const summary = summarizeRoom(room);
                  const balancePreview = computeRoomBalancePreview(room);
                  const myBalance = balancePreview.participants.find(
                    (p) => p.participant.isCurrentUser,
                  );

                  return (
                    <DataListItem
                      key={room.id}
                      className="hover:bg-secondary/30 space-y-3.5 p-4 sm:p-5"
                    >
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-muted-foreground font-mono text-[11px] font-semibold">
                              #{String(index + 1).padStart(2, "0")}
                            </span>
                            <span className="bg-secondary text-ink rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                              {room.code}
                            </span>
                            <RoomStatusBadge status={room.status} />
                          </div>
                          <Link
                            href={`/rooms/${room.id}`}
                            className="font-display text-foreground hover:text-primary block truncate text-lg font-bold transition-colors"
                          >
                            {room.name}
                          </Link>
                          <p className="text-muted-foreground line-clamp-2 text-sm">
                            {room.description}
                          </p>
                        </div>

                        <div className="bg-background border-border flex shrink-0 items-center justify-between gap-4 rounded-lg border px-3 py-2 sm:flex-col sm:items-end sm:gap-0.5">
                          <span className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                            Tu parte estimada
                          </span>
                          <MoneyDisplay
                            cents={myBalance?.totalCents ?? 0}
                            tone="primary"
                            className="text-lg"
                          />
                        </div>
                      </div>

                      <ProgressIndicator
                        value={summary.progressPercent}
                        label={`${summary.ticketsCount} ${summary.ticketsCount === 1 ? "ticket" : "tickets"} · ${formatQuantity(summary.assignedUnits)}/${formatQuantity(summary.totalUnits)} uds asignadas`}
                        summaryText={`${summary.progressPercent}%`}
                        tone={summary.progressPercent === 100 ? "success" : "primary"}
                      />

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <ParticipantAvatarGroup
                            participants={room.participants}
                            maxVisible={4}
                            showFinished
                            size="sm"
                          />
                          <span className="text-muted-foreground flex items-center gap-1 font-mono text-[11px]">
                            <Clock className="size-3" aria-hidden="true" />
                            <span>{room.updatedAtLabel}</span>
                          </span>
                        </div>

                        <div className="flex w-full items-center gap-2 sm:w-auto">
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="bg-background flex-1 gap-1.5 sm:flex-none"
                          >
                            <Link href={`/rooms/${room.id}/balance`}>
                              <Scale className="size-3.5" aria-hidden="true" />
                              <span>Balance</span>
                            </Link>
                          </Button>
                          <Button asChild size="sm" className="flex-1 gap-1.5 sm:flex-none">
                            <Link href={`/rooms/${room.id}`}>
                              <span>Abrir sala</span>
                              <ArrowRight className="size-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </DataListItem>
                  );
                })}
              </DataList>
            )}
          </section>

          {/* Activity Rail — Warm Toasted Cream Folio */}
          <aside aria-labelledby="activity-heading" className="min-w-0 space-y-3.5 lg:col-span-4">
            <div className="flex items-baseline justify-between">
              <h2 id="activity-heading" className="font-display text-foreground text-xl font-bold">
                Movimientos
              </h2>
              <span className="text-muted-foreground font-mono text-[11px] uppercase">En mesa</span>
            </div>

            <div className="border-border bg-secondary/65 divide-border divide-y divide-dashed rounded-xl border">
              {MOCK_RECENT_ACTIVITY.map((item) => (
                <div key={item.id} className="space-y-1.5 p-4">
                  <div className="flex items-start gap-2.5">
                    <span className="bg-ink text-ink-foreground mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold">
                      {item.actorInitials}
                    </span>
                    <div className="min-w-0 flex-1 text-xs leading-relaxed">
                      <p className="text-foreground">
                        <strong className="font-semibold">{item.actorName}</strong>{" "}
                        <span className="text-muted-foreground">{item.actionText}</span>
                      </p>
                      <div className="text-muted-foreground mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <Link
                          href={`/rooms/${item.roomId}`}
                          className="text-primary truncate font-semibold hover:underline"
                        >
                          {item.roomName}
                        </Link>
                        <span className="shrink-0 font-mono">{item.timeAgo}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}

      <JoinRoomDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </div>
  );
}
