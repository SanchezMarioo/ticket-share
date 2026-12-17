"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock3, Crown, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  updateManagedConfirmationAction,
  updateOwnConfirmationAction,
} from "@/features/participants/actions/participant.actions";
import type { RoomDetailRecord, RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { cn } from "@/lib/utils";

interface RoomConfirmationsPanelProps {
  room: RoomDetailRecord;
  currentParticipant: RoomParticipantSummary;
  participants: readonly RoomParticipantSummary[];
  isHost: boolean;
  isMutable: boolean;
  onOpenFinalizeDialog?: () => void;
}

export function RoomConfirmationsPanel({
  room,
  currentParticipant,
  participants,
  isHost,
  isMutable,
  onOpenFinalizeDialog,
}: RoomConfirmationsPanelProps) {
  const router = useRouter();
  const [isUpdatingOwn, setIsUpdatingOwn] = useState(false);
  const [updatingManagedId, setUpdatingManagedId] = useState<string | null>(null);

  const activeParticipants = participants.filter((p) => p.status === "active");
  const inactiveCount = participants.length - activeParticipants.length;

  const confirmedList = activeParticipants.filter((p) => p.confirmationStatus === "confirmed");
  const invalidatedList = activeParticipants.filter(
    (p) => p.confirmationStatus === "pending" && Boolean(p.confirmationInvalidatedAt),
  );
  const pendingList = activeParticipants.filter(
    (p) => p.confirmationStatus === "pending" && !p.confirmationInvalidatedAt,
  );

  const totalActive = activeParticipants.length;
  const confirmedCount = confirmedList.length;
  const progressPercent = totalActive > 0 ? Math.round((confirmedCount / totalActive) * 100) : 0;

  const isOwnConfirmed = currentParticipant.confirmationStatus === "confirmed";
  const wasOwnInvalidated =
    !isOwnConfirmed && Boolean(currentParticipant.confirmationInvalidatedAt);

  async function handleToggleOwnConfirmation() {
    if (isUpdatingOwn || !isMutable) {
      return;
    }

    const nextStatus = isOwnConfirmed ? "pending" : "confirmed";
    setIsUpdatingOwn(true);
    try {
      const result = await updateOwnConfirmationAction({
        roomId: room.id,
        confirmationStatus: nextStatus,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success(
        nextStatus === "confirmed"
          ? "Has confirmado que terminaste con tus consumos"
          : "Tu confirmación volvió a pendiente para seguir editando",
      );
      router.refresh();
    } catch {
      toast.error("Error de red al guardar tu confirmación.");
    } finally {
      setIsUpdatingOwn(false);
    }
  }

  async function handleToggleManagedConfirmation(participant: RoomParticipantSummary) {
    if (!isHost || !isMutable || updatingManagedId) {
      return;
    }

    const nextStatus = participant.confirmationStatus === "confirmed" ? "pending" : "confirmed";
    setUpdatingManagedId(participant.id);
    try {
      const result = await updateManagedConfirmationAction({
        roomId: room.id,
        participantId: participant.id,
        confirmationStatus: nextStatus,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        nextStatus === "confirmed"
          ? `${participant.displayName} marcado como confirmado`
          : `${participant.displayName} devuelto a pendiente`,
      );
      router.refresh();
    } catch {
      toast.error("Error de red al actualizar la confirmación administrada.");
    } finally {
      setUpdatingManagedId(null);
    }
  }

  if (room.status === "finalizada") {
    return null;
  }

  return (
    <div className="border-border bg-card space-y-4 rounded-2xl border p-4 sm:p-5">
      {/* Top row: Own «He terminado» action + Host finalize entry */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-foreground text-sm font-bold sm:text-base">
              Confirmación de consumos
            </h2>
            <Badge variant="outline" className="font-mono text-[11px]">
              {confirmedCount}/{totalActive} confirmados ({progressPercent}%)
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs">
            Confirmar «He terminado» indica al anfitrión que ya terminaste de revisar tus consumos,
            sin bloquear la sala ante nuevos cambios.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isMutable && (
            <Button
              type="button"
              variant={isOwnConfirmed ? "outline" : "default"}
              size="sm"
              disabled={isUpdatingOwn}
              onClick={() => void handleToggleOwnConfirmation()}
              className="gap-1.5"
            >
              {isOwnConfirmed ? (
                <>
                  <Clock3 className="size-3.5" aria-hidden="true" />
                  <span>Pasar mi parte a pendiente</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>He terminado</span>
                </>
              )}
            </Button>
          )}

          {isHost && onOpenFinalizeDialog && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onOpenFinalizeDialog}
              className="gap-1.5"
            >
              <Lock className="size-3.5" aria-hidden="true" />
              <span>Finalizar sala</span>
            </Button>
          )}
        </div>
      </div>

      {/* Contextual notice if own confirmation was automatically invalidated */}
      {wasOwnInvalidated && (
        <Alert>
          <RefreshCw className="size-4" aria-hidden="true" />
          <AlertTitle className="text-xs font-semibold">
            Tu confirmación volvió a pendiente automáticamente
          </AlertTitle>
          <AlertDescription className="text-xs">
            Tus consumos o un producto asignado se modificaron después de haber confirmado. Revisa
            tu parte y pulsa «He terminado» cuando estés listo.
          </AlertDescription>
        </Alert>
      )}

      {/* Progress bar */}
      <div className="space-y-1.5">
        <Progress value={progressPercent} aria-label="Progreso de confirmaciones de la sala" />
        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
          <span>
            Confirmados: {confirmedList.length} · Pendientes: {pendingList.length}
            {invalidatedList.length > 0 ? ` · Cambiaron consumos: ${invalidatedList.length}` : ""}
          </span>
          {inactiveCount > 0 && <span>{inactiveCount} baja(s) no bloquean el cierre</span>}
        </div>
      </div>

      {/* Host Detailed Confirmation Panel (and general read-only summary for everyone) */}
      <div
        className={cn(
          "grid gap-2 sm:grid-cols-2",
          activeParticipants.length >= 3 && "lg:grid-cols-3",
        )}
      >
        {activeParticipants.map((participant) => {
          const isConfirmed = participant.confirmationStatus === "confirmed";
          const isInvalidated = !isConfirmed && Boolean(participant.confirmationInvalidatedAt);
          const canHostToggleManaged =
            isHost && isMutable && participant.participantKind === "managed";

          return (
            <div
              key={participant.id}
              className="border-border bg-background/70 flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <ParticipantAvatar
                  size="sm"
                  participant={{
                    id: participant.id,
                    name: participant.displayName,
                    initials: participant.initials,
                    color: participant.colorToken,
                    isFinished: isConfirmed,
                    avatarUrl: participant.avatarUrl,
                  }}
                  showFinishedBadge
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-foreground truncate text-xs font-semibold">
                      {participant.displayName}
                    </span>
                    {participant.role === "host" && (
                      <Crown className="text-primary size-3 shrink-0" aria-hidden="true" />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    {isConfirmed ? (
                      <StatusBadge tone="success" label="Terminado" mono />
                    ) : isInvalidated ? (
                      <StatusBadge tone="warning" label="Cambió consumos" mono />
                    ) : (
                      <StatusBadge tone="neutral" label="Pendiente" mono />
                    )}
                  </div>
                </div>
              </div>

              {canHostToggleManaged && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={updatingManagedId === participant.id}
                  onClick={() => void handleToggleManagedConfirmation(participant)}
                  className="h-7 px-2 text-[11px]"
                >
                  {isConfirmed ? "Pendiente" : "Terminado"}
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {isHost && invalidatedList.length > 0 && (
        <p className="text-amber-700 flex items-center gap-1.5 text-[11px] dark:text-amber-300">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {invalidatedList.length === 1
              ? "1 participante modificó consumos tras confirmar y requiere nueva revisión (puedes cerrar igualmente si lo deseas)."
              : `${invalidatedList.length} participantes modificaron consumos tras confirmar y figuran como pendientes.`}
          </span>
        </p>
      )}
    </div>
  );
}
