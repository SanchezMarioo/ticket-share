"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Crown,
  LogOut,
  Pencil,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { DataList, DataListItem } from "@/components/shared/data-list";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  updateManagedConfirmationAction,
  updateOwnConfirmationAction,
} from "@/features/participants/actions/participant.actions";
import {
  LeaveOrRemoveParticipantDialog,
  ManagedParticipantDialog,
  TransferHostDialog,
} from "@/features/participants/components/participant-dialogs";
import type { ParticipantKind, ParticipantStatus } from "@/features/participants/types/participant";
import {
  isHostTransferAllowedStatus,
  isRoomMutableStatus,
  type RoomDetailRecord,
  type RoomParticipantSummary,
} from "@/features/rooms/types/room-domain";

interface ParticipantsSectionProps {
  room: RoomDetailRecord;
  currentParticipant: RoomParticipantSummary;
  participants: RoomParticipantSummary[];
  pendingIdentityConflictsCount: number;
}

const KIND_LABELS: Record<ParticipantKind, string> = {
  registered: "Registrado",
  guest: "Invitado",
  managed: "Administrado",
};

const PARTICIPANT_STATUS_UI: Record<
  ParticipantStatus,
  { label: string; tone: "success" | "warning" | "error" | "neutral" }
> = {
  active: { label: "Activo", tone: "success" },
  left: { label: "Abandonó", tone: "neutral" },
  removed: { label: "Expulsado", tone: "error" },
};

export function ParticipantsSection({
  room,
  currentParticipant,
  participants,
  pendingIdentityConflictsCount,
}: ParticipantsSectionProps) {
  const router = useRouter();
  const isHost = currentParticipant.role === "host";
  const isMutable = isRoomMutableStatus(room.status);
  const canTransferHost = isHost && isHostTransferAllowedStatus(room.status);

  const [managedDialogOpen, setManagedDialogOpen] = useState(false);
  const [editingManaged, setEditingManaged] = useState<RoomParticipantSummary | null>(null);
  const [leaveOrRemoveTarget, setLeaveOrRemoveTarget] = useState<{
    participant: RoomParticipantSummary;
    targetStatus: "left" | "removed";
  } | null>(null);
  const [transferTarget, setTransferTarget] = useState<RoomParticipantSummary | null>(null);
  const [isUpdatingConfirmation, setIsUpdatingConfirmation] = useState(false);
  const [updatingManagedId, setUpdatingManagedId] = useState<string | null>(null);

  const activeParticipants = participants.filter((item) => item.status === "active");
  const inactiveParticipants = participants.filter((item) => item.status !== "active");

  async function handleToggleOwnConfirmation() {
    if (isUpdatingConfirmation || !isMutable) {
      return;
    }

    const nextStatus =
      currentParticipant.confirmationStatus === "confirmed" ? "pending" : "confirmed";

    setIsUpdatingConfirmation(true);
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
          ? "Has marcado tus consumos como confirmados"
          : "Confirmación devuelta a pendiente",
      );
      router.refresh();
    } catch {
      toast.error("Error de red al actualizar tu estado de confirmación.");
    } finally {
      setIsUpdatingConfirmation(false);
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
      toast.error("Error de red al actualizar la confirmación del participante.");
    } finally {
      setUpdatingManagedId(null);
    }
  }

  return (
    <div className="space-y-5">
      {isHost && pendingIdentityConflictsCount > 0 && (
        <Alert>
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>Conflictos de identidad pendientes</AlertTitle>
          <AlertDescription>
            Hay {pendingIdentityConflictsCount}{" "}
            {pendingIdentityConflictsCount === 1 ? "conflicto detectado" : "conflictos detectados"}{" "}
            al convertir cuentas de invitados en esta sala. La resolución visual estará disponible
            en una fase posterior.
          </AlertDescription>
        </Alert>
      )}

      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Users className="text-primary size-4" aria-hidden="true" />
            <h2 className="font-display text-foreground text-base font-bold">
              Participantes activos ({activeParticipants.length})
            </h2>
          </div>
          <p className="text-muted-foreground text-xs">
            Diferencia usuarios registrados, invitados existentes y participantes administrados por
            el anfitrión.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isMutable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isUpdatingConfirmation}
              onClick={() => void handleToggleOwnConfirmation()}
              className="gap-1.5"
            >
              {currentParticipant.confirmationStatus === "confirmed" ? (
                <>
                  <Clock3 className="size-3.5" aria-hidden="true" />
                  <span>Pasar a pendiente</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>He terminado</span>
                </>
              )}
            </Button>
          )}

          {isHost && isMutable && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditingManaged(null);
                setManagedDialogOpen(true);
              }}
              className="gap-1.5"
            >
              <UserPlus className="size-3.5" aria-hidden="true" />
              <span>Añadir administrador</span>
            </Button>
          )}

          {!isHost && isMutable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setLeaveOrRemoveTarget({
                  participant: currentParticipant,
                  targetStatus: "left",
                })
              }
              className="text-destructive hover:text-destructive gap-1.5"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>Salir de la sala</span>
            </Button>
          )}
        </div>
      </div>

      {/* Active participants */}
      <DataList>
        {activeParticipants.map((participant) => {
          const canEditManaged = isHost && isMutable && participant.participantKind === "managed";
          const canRemoveParticipant = isHost && isMutable && participant.role !== "host";
          const canMakeHost =
            canTransferHost &&
            participant.participantKind === "registered" &&
            participant.id !== currentParticipant.id;

          return (
            <DataListItem
              key={participant.id}
              className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <ParticipantAvatar
                  participant={{
                    id: participant.id,
                    name: participant.displayName,
                    initials: participant.initials,
                    color: participant.colorToken,
                    isFinished: participant.confirmationStatus === "confirmed",
                    avatarUrl: participant.avatarUrl,
                  }}
                  showFinishedBadge
                />

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-foreground truncate text-sm font-semibold">
                      {participant.displayName}
                    </span>
                    <span className="text-muted-foreground font-mono text-xs">
                      ({participant.shortName})
                    </span>
                    {participant.isCurrentUser && (
                      <Badge variant="secondary" className="text-[10px]">
                        Tú
                      </Badge>
                    )}
                    {participant.role === "host" && (
                      <Badge className="gap-1 text-[10px]">
                        <Crown className="size-3" aria-hidden="true" />
                        <span>Anfitrión</span>
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-[10px]">
                      {KIND_LABELS[participant.participantKind]}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <StatusBadge
                      tone={participant.confirmationStatus === "confirmed" ? "success" : "warning"}
                      label={
                        participant.confirmationStatus === "confirmed"
                          ? "Terminado"
                          : participant.confirmationInvalidatedAt
                            ? "Cambió consumos"
                            : "Pendiente"
                      }
                      mono
                    />
                    <span className="text-muted-foreground">
                      {participant.ticketParticipationScope === "future_only"
                        ? "Solo tickets nuevos"
                        : "Todos los tickets"}
                    </span>
                  </div>
                </div>
              </div>

              {(canEditManaged || canMakeHost || canRemoveParticipant) && (
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  {canEditManaged && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updatingManagedId === participant.id}
                      className="h-8 gap-1 px-2.5 text-xs"
                      onClick={() => void handleToggleManagedConfirmation(participant)}
                    >
                      {participant.confirmationStatus === "confirmed" ? (
                        <>
                          <Clock3 className="size-3.5" aria-hidden="true" />
                          <span>Pendiente</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          <span>Terminado</span>
                        </>
                      )}
                    </Button>
                  )}
                  {canEditManaged && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 px-2.5 text-xs"
                      onClick={() => {
                        setEditingManaged(participant);
                        setManagedDialogOpen(true);
                      }}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                      <span>Editar</span>
                    </Button>
                  )}

                  {canMakeHost && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 px-2.5 text-xs"
                      onClick={() => setTransferTarget(participant)}
                    >
                      <Crown className="size-3.5" aria-hidden="true" />
                      <span>Hacer anfitrión</span>
                    </Button>
                  )}

                  {canRemoveParticipant && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive h-8 gap-1 px-2.5 text-xs"
                      onClick={() =>
                        setLeaveOrRemoveTarget({
                          participant,
                          targetStatus: "removed",
                        })
                      }
                    >
                      <UserMinus className="size-3.5" aria-hidden="true" />
                      <span>Expulsar</span>
                    </Button>
                  )}
                </div>
              )}
            </DataListItem>
          );
        })}
      </DataList>

      {/* Historical / inactive participants */}
      {inactiveParticipants.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <h3 className="text-muted-foreground font-mono text-xs uppercase">
            Historial de bajas ({inactiveParticipants.length})
          </h3>
          <DataList>
            {inactiveParticipants.map((participant) => {
              const statusUi = PARTICIPANT_STATUS_UI[participant.status];
              return (
                <DataListItem
                  key={participant.id}
                  className="bg-secondary/25 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-3 opacity-80">
                    <ParticipantAvatar
                      size="sm"
                      participant={{
                        id: participant.id,
                        name: participant.displayName,
                        initials: participant.initials,
                        color: participant.colorToken,
                        avatarUrl: participant.avatarUrl,
                      }}
                    />
                    <div>
                      <div className="text-foreground text-xs font-semibold">
                        {participant.displayName} ({KIND_LABELS[participant.participantKind]})
                      </div>
                      <div className="text-muted-foreground text-[11px]">
                        {participant.leftHandlingStrategy === "keep_consumptions"
                          ? "Conserva consumos previos"
                          : participant.leftHandlingStrategy === "release_consumptions"
                            ? "Consumos liberados"
                            : participant.leftHandlingStrategy === "redistribute_remaining"
                              ? "Consumos para redistribución"
                              : "Sin estrategia registrada"}
                      </div>
                    </div>
                  </div>
                  <StatusBadge tone={statusUi.tone} label={statusUi.label} mono />
                </DataListItem>
              );
            })}
          </DataList>
        </div>
      )}

      <ManagedParticipantDialog
        open={managedDialogOpen}
        onOpenChange={setManagedDialogOpen}
        roomId={room.id}
        participant={editingManaged}
      />

      <LeaveOrRemoveParticipantDialog
        open={leaveOrRemoveTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setLeaveOrRemoveTarget(null);
          }
        }}
        roomId={room.id}
        participant={leaveOrRemoveTarget?.participant ?? null}
        targetStatus={leaveOrRemoveTarget?.targetStatus ?? "left"}
      />

      <TransferHostDialog
        open={transferTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setTransferTarget(null);
          }
        }}
        roomId={room.id}
        targetParticipant={transferTarget}
      />
    </div>
  );
}
