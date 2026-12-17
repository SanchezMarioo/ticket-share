import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { ComandaStamp, TicketDivider, TicketShell } from "@/components/brand/ticket-motifs";
import { EmptyState, ErrorState } from "@/components/shared/state-feedback";
import { RoomStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { RoomFinalizedBalanceSection } from "@/features/balances/components/room-finalized-balance-section";
import { RoomProvisionalBalanceSection } from "@/features/balances/components/room-provisional-balance-section";
import type { ProvisionalRoomBalanceData } from "@/features/balances/services/provisional-balance";
import type { FinalizedRoomBalanceData } from "@/features/balances/types/snapshot";
import { RoomRealtimeListener } from "@/features/rooms/components/room-realtime-listener";
import type { RoomDetailData } from "@/features/rooms/types/room-domain";

interface RoomBalanceViewProps {
  detail: RoomDetailData | null;
  provisionalBalance: ProvisionalRoomBalanceData | null;
  finalizedBalance?: FinalizedRoomBalanceData | null;
  error?: string;
  viewerMode?: "registered" | "guest";
}

export function RoomBalanceView({
  detail,
  provisionalBalance,
  finalizedBalance = null,
  error,
  viewerMode = "registered",
}: RoomBalanceViewProps) {
  const backHref = viewerMode === "guest" ? "/rooms/join" : "/dashboard";
  const backLabel = viewerMode === "guest" ? "Unirse a otra sala" : "Volver al dashboard";

  if (error) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Link
          href={backHref}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
        <ErrorState
          title="No pudimos comprobar el balance de la sala"
          description={error}
          action={
            <Button asChild>
              <Link href={backHref}>{backLabel}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (!detail || (!provisionalBalance && !finalizedBalance)) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Link
          href={backHref}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
        <EmptyState
          title="Sala no encontrada o sin acceso"
          description="No existe ninguna sala con ese identificador a la que tu sesión actual pertenezca."
          icon={<Lock className="size-5" aria-hidden="true" />}
          action={
            <Button asChild>
              <Link href={backHref}>{backLabel}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { room, currentParticipant, participants } = detail;
  const isGuestViewer = viewerMode === "guest";
  const isHost = !isGuestViewer && currentParticipant.role === "host";
  const isFinalized = room.status === "finalizada" && finalizedBalance !== null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/rooms/${room.id}`}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Volver a {room.name}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {!isGuestViewer && <RoomRealtimeListener roomId={room.id} />}
          <ComandaStamp
            label={
              isFinalized
                ? `${room.currency} · Balance definitivo`
                : `${room.currency} · Balance provisional`
            }
            tone={isFinalized ? "primary" : "ink"}
          />
        </div>
      </div>

      <TicketShell perforatedBottom contentClassName="space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <RoomStatusBadge status={room.status} />
              <span className="bg-secondary text-ink rounded px-2 py-0.5 font-mono text-[11px] font-semibold">
                {room.roomCode}
              </span>
            </div>
            <h1 className="font-display text-foreground text-xl font-bold sm:text-2xl">
              {isFinalized
                ? `Balance definitivo de ${room.name}`
                : `Balance provisional de ${room.name}`}
            </h1>
          </div>
        </div>

        <TicketDivider />

        {isFinalized && finalizedBalance ? (
          <RoomFinalizedBalanceSection
            room={room}
            currentParticipant={currentParticipant}
            finalizedBalance={finalizedBalance}
          />
        ) : (
          provisionalBalance && (
            <RoomProvisionalBalanceSection
              room={room}
              isHost={isHost}
              currentParticipant={currentParticipant}
              participants={participants}
              provisionalBalance={provisionalBalance}
            />
          )
        )}
      </TicketShell>
    </div>
  );
}
