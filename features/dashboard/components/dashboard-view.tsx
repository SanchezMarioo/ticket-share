"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Clock,
  KeyRound,
  Plus,
  ReceiptText,
  RefreshCw,
  Scale,
  Search,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { ComandaStamp, TicketDivider, TicketShell } from "@/components/brand/ticket-motifs";
import { DataList, DataListItem } from "@/components/shared/data-list";
import { JoinRoomDialog } from "@/components/shared/join-room-dialog";
import { MoneyDisplay } from "@/components/shared/money-display";
import { ParticipantAvatar, ParticipantAvatarGroup } from "@/components/shared/participant-avatar";
import { EmptyState, ErrorState } from "@/components/shared/state-feedback";
import { RoomStatusBadge, StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWorkspaceDashboard } from "@/features/dashboard/components/workspace-dashboard-provider";
import type { DashboardData } from "@/features/dashboard/types/dashboard";
import { useCurrentUserProfile } from "@/features/profile/components/current-user-profile-provider";
import type { RoomAccessMode, RoomStatus } from "@/features/rooms/types/room-domain";
import { formatCents, formatRelativeTimeEs } from "@/lib/formatters";
import type { ActionResult } from "@/types/common";

type StatusFilter = "todas" | RoomStatus;

const ACCESS_MODE_LABELS: Record<RoomAccessMode, string> = {
  abierta: "Enlace abierto",
  por_codigo: "Por código",
  solo_invitacion: "Solo invitación",
};

export function DashboardLoadingSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando resumen real de salas">
      {/* Compact Header Skeleton */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2.5">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex gap-2.5">
          <Skeleton className="h-10 w-36" />
          <Skeleton className="h-10 w-32" />
        </div>
      </div>

      {/* Compact Personal Summary Strip Skeleton */}
      <div className="border-border bg-card space-y-4 rounded-xl border p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-5 w-24" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((idx) => (
            <Skeleton key={idx} className="h-20 w-full rounded-lg" />
          ))}
        </div>
      </div>

      {/* Main Content Grid Skeleton */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="border-border bg-card divide-border divide-y rounded-xl border lg:col-span-8">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="space-y-3 p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-5 w-20 rounded-md" />
              </div>
              <Skeleton className="h-3 w-72 max-w-full" />
            </div>
          ))}
        </div>
        <Skeleton className="h-52 w-full rounded-xl lg:col-span-4" />
      </div>
    </div>
  );
}

interface DashboardViewProps {
  initialResult: ActionResult<DashboardData>;
}

export function DashboardView({ initialResult }: DashboardViewProps) {
  const router = useRouter();
  const { profile } = useCurrentUserProfile();
  const { phase, isRefreshing, refreshDashboard, hydrateFromServer } = useWorkspaceDashboard();

  const [joinOpen, setJoinOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("todas");
  const [searchQuery, setSearchQuery] = useState("");
  const [isRetrying, setIsRetrying] = useState(false);
  const [clientOverride, setClientOverride] = useState<{
    baseInitial: ActionResult<DashboardData>;
    data: DashboardData | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    hydrateFromServer(initialResult);
  }, [initialResult, hydrateFromServer]);

  const hasCurrentOverride = clientOverride?.baseInitial === initialResult;
  const activeData = hasCurrentOverride
    ? (clientOverride.data ?? (initialResult.ok ? initialResult.data : null))
    : initialResult.ok
      ? initialResult.data
      : null;

  const activeError = hasCurrentOverride
    ? clientOverride.error
    : !initialResult.ok
      ? initialResult.error
      : null;

  const handleRetry = async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    const refreshed = await refreshDashboard();
    setClientOverride({
      baseInitial: initialResult,
      data: refreshed.ok ? refreshed.data : activeData,
      error: refreshed.ok ? null : refreshed.error,
    });
    if (refreshed.ok) {
      router.refresh();
    } else {
      toast.error(refreshed.error);
    }
    setIsRetrying(false);
  };

  const rooms = useMemo(() => activeData?.rooms ?? [], [activeData?.rooms]);
  const recentActivity = useMemo(
    () => activeData?.recentActivity ?? [],
    [activeData?.recentActivity],
  );

  const filteredRooms = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return rooms.filter((room) => {
      const matchesStatus = statusFilter === "todas" || room.status === statusFilter;
      const matchesQuery =
        !query ||
        room.name.toLowerCase().includes(query) ||
        room.roomCode.toLowerCase().includes(query) ||
        (room.description?.toLowerCase().includes(query) ?? false);
      return matchesStatus && matchesQuery;
    });
  }, [rooms, statusFilter, searchQuery]);

  // Only show skeleton when there is NO valid data yet and we are actively initializing or retrying.
  if (
    !activeData &&
    (isRetrying || phase === "initializing_auth" || phase === "loading_initial") &&
    !activeError
  ) {
    return <DashboardLoadingSkeleton />;
  }

  if (!activeData) {
    return (
      <ErrorState
        title="No hemos podido cargar tu dashboard"
        description={
          activeError ?? "Hubo un problema al recuperar tus salas y estadísticas desde Supabase."
        }
        action={
          <Button type="button" onClick={handleRetry} disabled={isRetrying} className="gap-2">
            <RefreshCw
              className={`size-4 ${isRetrying ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{isRetrying ? "Reintentando..." : "Reintentar"}</span>
          </Button>
        }
      />
    );
  }

  const { summary, unreadNotificationsCount } = activeData;
  const greetingName =
    profile?.user.shortName.trim() ||
    profile?.user.displayName.split(" ")[0] ||
    activeData.user.shortName.trim() ||
    activeData.user.displayName.split(" ")[0] ||
    "comensal";

  const activeBreakdownParts = [
    summary.currentOpenRoomsCount > 0 ? `${summary.currentOpenRoomsCount} abiertas` : null,
    summary.currentPendingReviewRoomsCount > 0
      ? `${summary.currentPendingReviewRoomsCount} en revisión`
      : null,
    summary.currentLockedRoomsCount > 0 ? `${summary.currentLockedRoomsCount} bloqueadas` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      {activeError && (
        <ErrorState
          title="No se pudo actualizar el resumen más reciente"
          description={activeError}
          action={
            <Button
              type="button"
              variant="outline"
              onClick={handleRetry}
              disabled={isRetrying || isRefreshing}
              className="gap-2"
            >
              <RefreshCw
                className={`size-4 ${isRetrying || isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{isRetrying || isRefreshing ? "Reintentando..." : "Reintentar"}</span>
            </Button>
          }
        />
      )}

      {/* Balanced Header: Greeting + Primary Actions on a Single Cohesive Band */}
      <header
        aria-labelledby="dashboard-greeting"
        className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <ComandaStamp label="Mesa de control" tone="ink" />
            <span className="text-muted-foreground font-mono text-xs">
              {summary.currentRoomsTotalCount}{" "}
              {summary.currentRoomsTotalCount === 1 ? "sala visible" : "salas visibles"}
            </span>
            {unreadNotificationsCount > 0 && (
              <Badge variant="outline" className="font-mono text-[11px]">
                {unreadNotificationsCount}{" "}
                {unreadNotificationsCount === 1 ? "aviso pendiente" : "avisos pendientes"}
              </Badge>
            )}
            {(isRefreshing || isRetrying) && (
              <span className="text-muted-foreground inline-flex items-center gap-1 font-mono text-[11px]">
                <RefreshCw className="size-3 animate-spin" aria-hidden="true" />
                <span>Actualizando...</span>
              </span>
            )}
          </div>

          <h1
            id="dashboard-greeting"
            className="font-display text-foreground text-2xl font-extrabold tracking-tight sm:text-3xl"
          >
            Hola, {greetingName}
          </h1>

          <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed">
            {summary.currentRoomsTotalCount === 0 ? (
              "Todavía no participas en ninguna sala. Crea una nueva sala o únete con un código o enlace de invitación para empezar."
            ) : (
              <>
                Participas actualmente en{" "}
                <strong className="text-foreground font-semibold">
                  {summary.currentRoomsTotalCount}{" "}
                  {summary.currentRoomsTotalCount === 1 ? "sala" : "salas"}
                </strong>{" "}
                ({summary.currentActiveRoomsCount}{" "}
                {summary.currentActiveRoomsCount === 1 ? "activa" : "activas"} y{" "}
                {summary.currentFinalizedRoomsCount}{" "}
                {summary.currentFinalizedRoomsCount === 1 ? "finalizada" : "finalizadas"}).
              </>
            )}
          </p>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2.5 sm:flex sm:items-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => setJoinOpen(true)}
            className="bg-card border-border-strong h-10 gap-2"
          >
            <KeyRound className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Unirse con código</span>
          </Button>
          <Button asChild className="h-10 gap-2 font-semibold">
            <Link href="/rooms/new">
              <Plus className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Crear sala</span>
            </Link>
          </Button>
        </div>
      </header>

      {/* Compact Personal Summary Strip — proportional weight, strict current vs historical separation */}
      <section id="estadisticas" aria-label="Resumen personal" className="scroll-mt-20">
        <TicketShell contentClassName="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-foreground font-mono text-[11px] font-semibold tracking-wider uppercase">
              Resumen personal · Cuenta real
            </span>
            <ComandaStamp label="EN DIRECTO" tone="primary" />
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="border-border bg-secondary/35 rounded-lg border px-3.5 py-2.5">
              <p className="text-muted-foreground font-mono text-[10px] font-semibold tracking-wider uppercase">
                Alojadas ahora
              </p>
              <p className="font-display text-foreground tabular-amount mt-1 text-2xl font-extrabold">
                {summary.currentHostedRoomsCount}
              </p>
              <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
                Salas que alojas actualmente
              </p>
            </div>

            <div className="border-border bg-secondary/35 rounded-lg border px-3.5 py-2.5">
              <p className="text-muted-foreground font-mono text-[10px] font-semibold tracking-wider uppercase">
                Participando
              </p>
              <p className="font-display text-foreground tabular-amount mt-1 text-2xl font-extrabold">
                {summary.currentParticipatingOnlyRoomsCount}
              </p>
              <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
                Alojadas por otros usuarios
              </p>
            </div>

            <div className="border-border bg-secondary/35 rounded-lg border px-3.5 py-2.5">
              <p className="text-muted-foreground font-mono text-[10px] font-semibold tracking-wider uppercase">
                Salas activas
              </p>
              <p className="font-display text-foreground tabular-amount mt-1 text-2xl font-extrabold">
                {summary.currentActiveRoomsCount}
              </p>
              <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
                {activeBreakdownParts.length > 0
                  ? activeBreakdownParts.join(" · ")
                  : "Sin salas en curso"}
              </p>
            </div>

            <div className="border-border bg-secondary/35 rounded-lg border px-3.5 py-2.5">
              <p className="text-muted-foreground font-mono text-[10px] font-semibold tracking-wider uppercase">
                Finalizadas
              </p>
              <p className="font-display text-foreground tabular-amount mt-1 text-2xl font-extrabold">
                {summary.currentFinalizedRoomsCount}
              </p>
              <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
                Salas cerradas visibles
              </p>
            </div>
          </div>

          <TicketDivider className="my-3.5" />

          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs">
            <span className="text-muted-foreground font-mono text-[10px] font-semibold tracking-widest uppercase">
              Histórico acumulado:
            </span>
            <span className="text-muted-foreground">
              Salas creadas como anfitrión:{" "}
              <strong className="text-foreground tabular-amount font-mono">
                {summary.historicalHostedRoomsCount}
              </strong>
            </span>
            <span className="text-muted-foreground">
              Participaciones totales:{" "}
              <strong className="text-foreground tabular-amount font-mono">
                {summary.historicalParticipatedRoomsCount}
              </strong>
            </span>
            <span className="text-muted-foreground">
              Finalizadas:{" "}
              <strong className="text-foreground tabular-amount font-mono">
                {summary.historicalFinalizedRoomsCount}
              </strong>
            </span>
            {summary.historicalTicketsSharedCount > 0 && (
              <span className="text-muted-foreground">
                Tickets cerrados:{" "}
                <strong className="text-foreground tabular-amount font-mono">
                  {summary.historicalTicketsSharedCount}
                </strong>
              </span>
            )}
            {summary.currencyStatistics.map((stat) => (
              <span key={stat.currency} className="text-muted-foreground">
                Consumo ({stat.currency}):{" "}
                <strong className="text-foreground tabular-amount font-mono">
                  {formatCents(stat.cumulativeConsumedCents, stat.currency)}
                </strong>
              </span>
            ))}
          </div>
        </TicketShell>
      </section>

      {/* Main Content Grid: Real Rooms + Activity Feed */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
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

            {rooms.length > 0 && (
              <div className="relative w-full sm:w-56">
                <Search
                  className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                  aria-hidden="true"
                />
                <Input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Buscar sala o código..."
                  className="bg-card h-9 pl-9 text-sm"
                />
              </div>
            )}
          </div>

          {rooms.length === 0 ? (
            <EmptyState
              title="Aún no participas en ninguna sala"
              description="Crea una sala para repartir gastos con tu grupo o entra mediante un código o enlace de invitación."
              action={
                <>
                  <Button asChild>
                    <Link href="/rooms/new" className="gap-1.5">
                      <Plus className="size-4" aria-hidden="true" />
                      <span>Crear sala</span>
                    </Link>
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setJoinOpen(true)}>
                    Unirse con código
                  </Button>
                </>
              }
            />
          ) : (
            <>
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
                    value="abierta"
                    className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                  >
                    Abiertas ({summary.currentOpenRoomsCount})
                  </TabsTrigger>
                  <TabsTrigger
                    value="pendiente_revision"
                    className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                  >
                    Pendientes ({summary.currentPendingReviewRoomsCount})
                  </TabsTrigger>
                  <TabsTrigger
                    value="bloqueada"
                    className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                  >
                    Bloqueadas ({summary.currentLockedRoomsCount})
                  </TabsTrigger>
                  <TabsTrigger
                    value="finalizada"
                    className="border-border bg-card data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1.5 font-mono text-xs"
                  >
                    Finalizadas ({summary.currentFinalizedRoomsCount})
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
                  {filteredRooms.map((room, index) => (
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
                              {room.roomCode}
                            </span>
                            <RoomStatusBadge status={room.status} />
                            <StatusBadge
                              tone={room.isCurrentHost ? "info" : "neutral"}
                              label={room.isCurrentHost ? "Anfitrión" : "Participante"}
                              withIcon={false}
                            />
                          </div>

                          <Link
                            href={`/rooms/${room.id}`}
                            className="font-display text-foreground hover:text-primary block truncate text-lg font-bold transition-colors"
                          >
                            {room.name}
                          </Link>

                          {room.description && (
                            <p className="text-muted-foreground line-clamp-2 text-sm">
                              {room.description}
                            </p>
                          )}
                        </div>

                        {room.status === "finalizada" && room.finalSnapshot ? (
                          <div className="bg-background border-border flex shrink-0 items-center justify-between gap-4 rounded-lg border px-3 py-2 sm:flex-col sm:items-end sm:gap-0.5">
                            <span className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                              {room.finalSnapshot.myTotalDueCents !== null
                                ? "Tu parte final"
                                : "Total de la sala"}
                            </span>
                            <MoneyDisplay
                              cents={
                                room.finalSnapshot.myTotalDueCents ??
                                room.finalSnapshot.roomGrandTotalCents
                              }
                              currency={room.currency}
                              tone="primary"
                              className="text-lg"
                            />
                          </div>
                        ) : (
                          <div className="bg-background border-border flex shrink-0 items-center justify-between gap-3 rounded-lg border px-3 py-2 sm:flex-col sm:items-end sm:gap-0.5">
                            <span className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                              Configuración
                            </span>
                            <span className="text-foreground font-mono text-xs font-semibold">
                              {room.currency} · {ACCESS_MODE_LABELS[room.accessMode]}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                        <div className="flex flex-wrap items-center gap-3">
                          {room.activeParticipants.length > 0 && (
                            <ParticipantAvatarGroup
                              participants={room.activeParticipants.map((participant) => ({
                                id: participant.id,
                                name: participant.displayName,
                                initials: participant.initials,
                                color: participant.color,
                                avatarUrl: participant.avatarUrl,
                                isFinished: participant.confirmationStatus === "confirmed",
                              }))}
                              maxVisible={4}
                              size="sm"
                            />
                          )}
                          <span className="text-muted-foreground inline-flex items-center gap-1 font-mono text-[11px]">
                            <Users className="size-3" aria-hidden="true" />
                            <span>
                              {room.activeParticipantsCount}{" "}
                              {room.activeParticipantsCount === 1
                                ? "participante"
                                : "participantes"}
                            </span>
                          </span>
                          <span className="text-muted-foreground flex items-center gap-1 font-mono text-[11px]">
                            <Clock className="size-3" aria-hidden="true" />
                            <span>{formatRelativeTimeEs(room.lastActivityAt)}</span>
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
                  ))}
                </DataList>
              )}
            </>
          )}
        </section>

        {/* Activity Rail — aligned with Rooms heading, compact height */}
        <aside aria-labelledby="activity-heading" className="min-w-0 space-y-4 lg:col-span-4">
          <div className="flex min-h-9 items-baseline justify-between">
            <h2 id="activity-heading" className="font-display text-foreground text-xl font-bold">
              Actividad reciente
            </h2>
            <span className="text-muted-foreground font-mono text-[11px] uppercase">En sala</span>
          </div>

          {recentActivity.length === 0 ? (
            <div className="border-border bg-secondary/45 rounded-xl border border-dashed p-5 text-center">
              <p className="text-foreground text-sm font-semibold">
                Todavía no hay actividad registrada
              </p>
              <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                Aquí aparecerán los movimientos reales cuando crees salas, entren participantes o se
                cierren balances.
              </p>
            </div>
          ) : (
            <div className="border-border bg-secondary/65 divide-border divide-y divide-dashed rounded-xl border">
              {recentActivity.map((item) => (
                <div key={item.id} className="space-y-1.5 p-4">
                  <div className="flex items-start gap-2.5">
                    <ParticipantAvatar
                      participant={{
                        name: item.actorName,
                        initials: item.actorInitials,
                        color: item.actorColor,
                        avatarUrl: item.actorAvatarUrl,
                      }}
                      size="sm"
                      className="mt-0.5"
                    />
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
                        <span className="shrink-0 font-mono">
                          {formatRelativeTimeEs(item.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      <JoinRoomDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </div>
  );
}
