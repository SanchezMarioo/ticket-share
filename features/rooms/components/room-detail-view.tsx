"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  LogOut,
  Unlock,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import {
  ComandaStamp,
  ThermalLeader,
  TicketDivider,
  TicketShell,
} from "@/components/brand/ticket-motifs";
import { DataList, DataListItem } from "@/components/shared/data-list";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { RoomStatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdditionalConceptsSection } from "@/features/balances/components/additional-concepts-section";
import { RoomFinalizedBalanceSection } from "@/features/balances/components/room-finalized-balance-section";
import { RoomProvisionalBalanceSection } from "@/features/balances/components/room-provisional-balance-section";
import {
  computeProvisionalRoomBalance,
  type ProvisionalRoomBalanceData,
} from "@/features/balances/services/provisional-balance";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import type { FinalizedRoomBalanceData } from "@/features/balances/types/snapshot";
import { useOptionalWorkspaceDashboard } from "@/features/dashboard/components/workspace-dashboard-provider";
import { ParticipantsSection } from "@/features/participants/components/participants-section";
import { RoomConfirmationsPanel } from "@/features/participants/components/room-confirmations-panel";
import {
  lockRoomAction,
  revokeGuestSessionAction,
  unlockRoomAction,
  updateRoomReviewStatusAction,
} from "@/features/rooms/actions/room.actions";
import { FinalizeRoomDialog } from "@/features/rooms/components/finalize-room-dialog";
import { RoomAccessPanel } from "@/features/rooms/components/room-access-panel";
import { RoomRealtimeListener } from "@/features/rooms/components/room-realtime-listener";
import { isRoomMutableStatus, type RoomDetailData } from "@/features/rooms/types/room-domain";
import { RoomTicketsSection } from "@/features/tickets/components/room-tickets-section";
import { filterVisibleTicketsForParticipant } from "@/features/tickets/services/ticket-service";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

interface RoomDetailViewProps {
  detail: RoomDetailData;
  tickets?: readonly TicketDetailSummary[];
  additionalConcepts?: readonly RoomAdditionalConceptDetail[];
  provisionalBalance?: ProvisionalRoomBalanceData | null;
  finalizedBalance?: FinalizedRoomBalanceData | null;
  justCreated?: boolean;
  viewerMode?: "registered" | "guest";
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function RoomDetailView({
  detail,
  tickets = [],
  additionalConcepts = [],
  provisionalBalance = null,
  finalizedBalance = null,
  justCreated = false,
  viewerMode = "registered",
}: RoomDetailViewProps) {
  const router = useRouter();
  const dashboardCtx = useOptionalWorkspaceDashboard();
  const { room, currentParticipant, hostParticipant, participants, invitations, recentEvents } =
    detail;

  const isGuestViewer = viewerMode === "guest";
  const isHost = !isGuestViewer && currentParticipant.role === "host";
  const isMutable = isRoomMutableStatus(room.status);
  const activeCount = participants.filter((item) => item.status === "active").length;
  const visibleTicketCount = filterVisibleTicketsForParticipant(tickets, isHost).length;

  const resolvedProvisionalBalance =
    provisionalBalance ??
    computeProvisionalRoomBalance({
      roomId: room.id,
      currency: room.currency,
      participants,
      tickets,
      additionalConcepts,
      manualExpenses: [],
      currentParticipantId: currentParticipant.id,
    });

  const [isUpdatingLifecycle, setIsUpdatingLifecycle] = useState(false);
  const [finalizeDialogOpen, setFinalizeDialogOpen] = useState(false);
  const isFinalized = room.status === "finalizada";

  async function handleRevokeGuestSession() {
    if (isUpdatingLifecycle) return;
    setIsUpdatingLifecycle(true);
    try {
      await revokeGuestSessionAction();
      toast.success("Sesión de invitado cerrada");
      router.push("/rooms/join");
      router.refresh();
    } catch {
      toast.error("No se pudo cerrar la sesión de invitado.");
    } finally {
      setIsUpdatingLifecycle(false);
    }
  }

  async function runLifecycleAction(
    fn: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>,
    successMessage: string,
  ) {
    if (isUpdatingLifecycle) {
      return;
    }

    setIsUpdatingLifecycle(true);
    try {
      const result = await fn();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(successMessage);
      if (dashboardCtx) {
        void dashboardCtx.refreshDashboard();
      }
      router.refresh();
    } catch {
      toast.error("Error de red al cambiar el estado de la sala.");
    } finally {
      setIsUpdatingLifecycle(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Top navigation & realtime indicator */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={isGuestViewer ? "/rooms/join" : "/dashboard"}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{isGuestViewer ? "Unirse a otra sala" : "Volver al dashboard"}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {isGuestViewer ? (
            <ComandaStamp label="Modo invitado" tone="primary" />
          ) : (
            <RoomRealtimeListener roomId={room.id} />
          )}
          <ComandaStamp label={room.currency} tone="ink" />
        </div>
      </div>

      {isGuestViewer && (
        <Alert>
          <UserPlus className="size-4" aria-hidden="true" />
          <AlertTitle>Participando como invitado ({currentParticipant.displayName})</AlertTitle>
          <AlertDescription className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs">
              Tu sesión está guardada en este navegador. Si creas una cuenta ahora, tus
              participaciones como invitado se convertirán automáticamente.
            </span>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href={`/sign-up?redirect_url=${encodeURIComponent(`/rooms/${room.id}`)}`}>
                  Guardar cuenta
                </Link>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isUpdatingLifecycle}
                onClick={() => void handleRevokeGuestSession()}
                className="gap-1.5"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                <span>Salir del modo invitado</span>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {justCreated && (
        <Alert className="border-success-border bg-success-surface">
          <CheckCircle2 className="text-success-foreground size-4" aria-hidden="true" />
          <AlertTitle>Sala creada correctamente</AlertTitle>
          <AlertDescription>
            Ya puedes compartir el código <strong className="font-mono">{room.roomCode}</strong> o
            generar enlaces de invitación privados desde la pestaña Resumen y gestionar
            participantes administrados.
          </AlertDescription>
        </Alert>
      )}

      {!isMutable && (
        <Alert>
          <Lock className="size-4" aria-hidden="true" />
          <AlertTitle>
            {isFinalized
              ? "Sala finalizada (historial inmutable)"
              : "Sala bloqueada por el anfitrión"}
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {isFinalized
                ? "Esta sala es de solo lectura para proteger los snapshots financieros cerrados."
                : "Las modificaciones operativas están pausadas hasta que el anfitrión la desbloquee. Solo la transferencia de anfitrión permanece disponible."}
            </span>
            {isFinalized && (
              <Button asChild size="sm" variant="outline" className="shrink-0">
                <Link href={`/rooms/${room.id}/balance`}>Ver balance definitivo</Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Room header ticket sheet */}
      <TicketShell perforatedTop contentClassName="space-y-4 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <RoomStatusBadge status={room.status} />
              <span className="bg-secondary text-ink rounded px-2 py-0.5 font-mono text-[11px] font-semibold">
                {room.roomCode}
              </span>
              <span className="text-muted-foreground font-mono text-[11px]">
                {activeCount} {activeCount === 1 ? "participante activo" : "participantes activos"}
              </span>
            </div>

            <h1 className="font-display text-foreground text-2xl font-extrabold tracking-tight break-words sm:text-3xl">
              {room.name}
            </h1>

            {room.description && (
              <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed">
                {room.description}
              </p>
            )}
          </div>

          {isHost && room.status !== "finalizada" && (
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
              {room.status === "abierta" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUpdatingLifecycle}
                  onClick={() =>
                    void runLifecycleAction(
                      () => updateRoomReviewStatusAction(room.id, "pendiente_revision"),
                      "Sala marcada como pendiente de revisión",
                    )
                  }
                  className="gap-1.5"
                >
                  <ClipboardCheck className="size-3.5" aria-hidden="true" />
                  <span>Pasar a revisión</span>
                </Button>
              )}

              {room.status === "pendiente_revision" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUpdatingLifecycle}
                  onClick={() =>
                    void runLifecycleAction(
                      () => updateRoomReviewStatusAction(room.id, "abierta"),
                      "Sala devuelta a estado abierta",
                    )
                  }
                  className="gap-1.5"
                >
                  <ClipboardCheck className="size-3.5" aria-hidden="true" />
                  <span>Volver a abierta</span>
                </Button>
              )}

              {isMutable ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUpdatingLifecycle}
                  onClick={() =>
                    void runLifecycleAction(
                      () => lockRoomAction(room.id),
                      "Sala bloqueada correctamente",
                    )
                  }
                  className="gap-1.5"
                >
                  <Lock className="size-3.5" aria-hidden="true" />
                  <span>Bloquear sala</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={isUpdatingLifecycle}
                  onClick={() =>
                    void runLifecycleAction(
                      () => unlockRoomAction(room.id, "abierta"),
                      "Sala desbloqueada",
                    )
                  }
                  className="gap-1.5"
                >
                  <Unlock className="size-3.5" aria-hidden="true" />
                  <span>Desbloquear sala</span>
                </Button>
              )}

              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isUpdatingLifecycle}
                onClick={() => setFinalizeDialogOpen(true)}
                className="gap-1.5"
              >
                <Lock className="size-3.5" aria-hidden="true" />
                <span>Finalizar sala</span>
              </Button>
            </div>
          )}
        </div>
      </TicketShell>

      {/* Participant Confirmations & Host Progress Panel */}
      {!isFinalized && (
        <RoomConfirmationsPanel
          room={room}
          currentParticipant={currentParticipant}
          participants={participants}
          isHost={isHost}
          isMutable={isMutable}
          onOpenFinalizeDialog={isHost ? () => setFinalizeDialogOpen(true) : undefined}
        />
      )}

      {/* Main domain tabs */}
      <Tabs
        defaultValue={isFinalized ? "balance" : justCreated ? "summary" : "participants"}
        className="space-y-4"
      >
        <TabsList className="grid w-full grid-cols-2 sm:grid-cols-5">
          <TabsTrigger value="summary">Resumen</TabsTrigger>
          <TabsTrigger value="participants">Participantes ({activeCount})</TabsTrigger>
          <TabsTrigger value="tickets">Tickets ({visibleTicketCount})</TabsTrigger>
          <TabsTrigger value="concepts">Conceptos ({additionalConcepts.length})</TabsTrigger>
          <TabsTrigger value="balance">
            {isFinalized ? "Balance definitivo" : "Balance"}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Resumen */}
        <TabsContent value="summary" className="space-y-6">
          <TicketShell contentClassName="space-y-5 p-5 sm:p-6">
            <div>
              <h2 className="font-display text-foreground text-base font-bold">Ficha de la sala</h2>
              <p className="text-muted-foreground text-xs">
                Datos persistidos en PostgreSQL con acceso verificado por RLS.
              </p>
            </div>

            <div className="space-y-3">
              <ThermalLeader
                label="Anfitrión actual"
                value={hostParticipant ? hostParticipant.displayName : "No asignado"}
              />
              <ThermalLeader label="Divisa única" value={room.currency} />
              <ThermalLeader label="Creada el" value={formatDateTime(room.createdAt)} />
              <ThermalLeader label="Última actividad" value={formatDateTime(room.lastActivityAt)} />
            </div>

            <TicketDivider />

            <RoomAccessPanel room={room} isHost={isHost} invitations={invitations} />
          </TicketShell>

          <TicketShell contentClassName="space-y-4 p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <Activity className="text-primary size-4" aria-hidden="true" />
              <h2 className="font-display text-foreground text-base font-bold">
                Actividad reciente de la sala
              </h2>
            </div>

            {recentEvents.length === 0 ? (
              <p className="text-muted-foreground border-border rounded-lg border border-dashed p-4 text-xs">
                Todavía no hay eventos registrados en el historial de esta sala.
              </p>
            ) : (
              <DataList>
                {recentEvents.map((event) => (
                  <DataListItem key={event.id} className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <ParticipantAvatar
                        size="sm"
                        participant={{
                          name: event.actorName,
                          initials: event.actorInitials,
                          color: event.actorColor,
                          avatarUrl: event.actorAvatarUrl,
                        }}
                      />
                      <div className="min-w-0">
                        <p className="text-foreground truncate text-xs font-medium">
                          <span className="font-semibold">{event.actorName}</span> ·{" "}
                          {event.actionText}
                        </p>
                        <p className="text-muted-foreground font-mono text-[11px]">
                          {formatDateTime(event.createdAt)}
                        </p>
                      </div>
                    </div>
                  </DataListItem>
                ))}
              </DataList>
            )}
          </TicketShell>
        </TabsContent>

        {/* Tab 2: Participantes */}
        <TabsContent value="participants">
          <TicketShell contentClassName="p-5 sm:p-6">
            <ParticipantsSection
              room={room}
              currentParticipant={currentParticipant}
              participants={participants}
              pendingIdentityConflictsCount={detail.pendingIdentityConflictsCount}
            />
          </TicketShell>
        </TabsContent>

        {/* Tab 3: Tickets */}
        <TabsContent value="tickets">
          <TicketShell contentClassName="p-5 sm:p-6">
            <RoomTicketsSection
              room={room}
              isHost={isHost}
              currentParticipant={currentParticipant}
              participants={participants}
              tickets={tickets}
              additionalConcepts={additionalConcepts}
            />
          </TicketShell>
        </TabsContent>

        {/* Tab 4: Conceptos adicionales */}
        <TabsContent value="concepts">
          <TicketShell contentClassName="p-5 sm:p-6">
            <AdditionalConceptsSection
              room={room}
              isHost={isHost}
              currentParticipant={currentParticipant}
              participants={participants}
              tickets={tickets}
              concepts={additionalConcepts}
            />
          </TicketShell>
        </TabsContent>

        {/* Tab 5: Balance provisional o definitivo */}
        <TabsContent value="balance">
          <TicketShell contentClassName="p-5 sm:p-6">
            {isFinalized && finalizedBalance ? (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/rooms/${room.id}/balance`}>Vista dedicada del historial</Link>
                  </Button>
                </div>
                <RoomFinalizedBalanceSection
                  room={room}
                  currentParticipant={currentParticipant}
                  finalizedBalance={finalizedBalance}
                />
              </div>
            ) : (
              <RoomProvisionalBalanceSection
                room={room}
                isHost={isHost}
                currentParticipant={currentParticipant}
                participants={participants}
                provisionalBalance={resolvedProvisionalBalance}
                detailHref={`/rooms/${room.id}/balance`}
              />
            )}
          </TicketShell>
        </TabsContent>
      </Tabs>

      {isHost && !isFinalized && (
        <FinalizeRoomDialog
          open={finalizeDialogOpen}
          onOpenChange={setFinalizeDialogOpen}
          room={room}
          participants={participants}
          provisionalBalance={resolvedProvisionalBalance}
          pendingIdentityConflictsCount={detail.pendingIdentityConflictsCount}
        />
      )}
    </div>
  );
}
