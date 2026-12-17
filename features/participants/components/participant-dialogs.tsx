"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, LogOut, UserCog, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useOptionalWorkspaceDashboard } from "@/features/dashboard/components/workspace-dashboard-provider";
import {
  addManagedParticipantAction,
  removeOrLeaveParticipantAction,
  transferRoomHostAction,
  updateManagedParticipantAction,
} from "@/features/participants/actions/participant.actions";
import type {
  LeftHandlingStrategy,
  TicketParticipationScope,
} from "@/features/participants/types/participant";
import {
  PARTICIPANT_COLOR_OPTIONS,
  type ParticipantColorToken,
} from "@/features/profile/schemas/profile.schema";
import type { RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { cn } from "@/lib/utils";

const COLOR_SWATCH_CLASS: Record<ParticipantColorToken, string> = {
  teal: "bg-[var(--participant-teal)]",
  cobalt: "bg-[var(--participant-cobalt)]",
  ochre: "bg-[var(--participant-ochre)]",
  plum: "bg-[var(--participant-plum)]",
  rose: "bg-[var(--participant-rose)]",
  cyan: "bg-[var(--participant-cyan)]",
  olive: "bg-[var(--participant-olive)]",
  indigo: "bg-[var(--participant-indigo)]",
};

const LEFT_STRATEGY_OPTIONS: Array<{
  value: LeftHandlingStrategy;
  label: string;
  description: string;
}> = [
  {
    value: "keep_consumptions",
    label: "Mantener consumos asignados",
    description:
      "Conserva los productos ya asignados a esta persona para preservar su parte histórica.",
  },
  {
    value: "release_consumptions",
    label: "Liberar consumos como pendientes",
    description: "Libera las unidades consumidas para poder reasignarlas manualmente en tickets.",
  },
  {
    value: "redistribute_remaining",
    label: "Redistribuir entre activos",
    description: "Prepara los consumos asignados para redistribución entre el resto de la sala.",
  },
];

interface ManagedParticipantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  participant: RoomParticipantSummary | null;
}

function ManagedParticipantDialogInner({
  onOpenChange,
  roomId,
  participant,
}: Omit<ManagedParticipantDialogProps, "open">) {
  const router = useRouter();
  const isEditing = participant !== null;

  const [displayName, setDisplayName] = useState(participant?.displayName ?? "");
  const [shortName, setShortName] = useState(participant?.shortName ?? "");
  const [colorToken, setColorToken] = useState<ParticipantColorToken>(
    participant?.colorToken ?? "cobalt",
  );
  const [ticketParticipationScope, setTicketParticipationScope] =
    useState<TicketParticipationScope>("all_existing_and_future");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    setErrorMessage(null);

    if (!displayName.trim() || !shortName.trim()) {
      setErrorMessage("Completa el nombre completo y el nombre corto.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = isEditing
        ? await updateManagedParticipantAction({
            roomId,
            participantId: participant.id,
            displayName,
            shortName,
            colorToken,
          })
        : await addManagedParticipantAction({
            roomId,
            displayName,
            shortName,
            colorToken,
            ticketParticipationScope,
          });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      toast.success(
        isEditing
          ? "Participante administrado actualizado"
          : "Participante administrado añadido a la sala",
      );
      onOpenChange(false);
      router.refresh();
    } catch {
      setErrorMessage("Error de red al guardar el participante administrado.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <div className="flex items-center gap-2">
          <span className="bg-primary-subtle text-primary flex size-8 items-center justify-center rounded-lg">
            {isEditing ? (
              <UserCog className="size-4" aria-hidden="true" />
            ) : (
              <UserPlus className="size-4" aria-hidden="true" />
            )}
          </span>
          <DialogTitle className="font-display text-lg font-bold">
            {isEditing ? "Editar participante administrado" : "Añadir participante administrado"}
          </DialogTitle>
        </div>
        <DialogDescription>
          {isEditing
            ? "Actualiza cómo aparece este participante gestionado por el anfitrión."
            : "Crea una plaza gestionada por el anfitrión para alguien sin cuenta o dispositivo en la mesa."}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {errorMessage && (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="managed-display-name"
            className="text-foreground block text-xs font-semibold"
          >
            Nombre completo
          </label>
          <Input
            id="managed-display-name"
            value={displayName}
            onChange={(event) => {
              const next = event.target.value;
              setDisplayName(next);
              if (!isEditing && (!shortName || displayName.startsWith(shortName))) {
                setShortName(next.trim().slice(0, 14));
              }
            }}
            placeholder="Ej. Carlos Ruiz"
            maxLength={80}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="managed-short-name"
            className="text-foreground block text-xs font-semibold"
          >
            Nombre corto (avatar y listados)
          </label>
          <Input
            id="managed-short-name"
            value={shortName}
            onChange={(event) => setShortName(event.target.value)}
            placeholder="Ej. Carlos"
            maxLength={24}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-2">
          <span className="text-foreground block text-xs font-semibold">Color identificativo</span>
          <div className="grid grid-cols-4 gap-2">
            {PARTICIPANT_COLOR_OPTIONS.map((option) => {
              const active = colorToken === option.token;
              return (
                <button
                  key={option.token}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setColorToken(option.token)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-all",
                    active
                      ? "border-primary bg-primary-subtle/35 ring-primary/30 ring-2"
                      : "border-border bg-secondary/35 hover:border-border-strong",
                  )}
                >
                  <span
                    className={cn("size-3 shrink-0 rounded-full", COLOR_SWATCH_CLASS[option.token])}
                    aria-hidden="true"
                  />
                  <span className="truncate">{option.label.split(" ")[0]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {!isEditing && (
          <div className="space-y-2">
            <span className="text-foreground block text-xs font-semibold">
              Alcance en los tickets
            </span>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setTicketParticipationScope("all_existing_and_future")}
                className={cn(
                  "rounded-lg border p-2.5 text-left text-xs",
                  ticketParticipationScope === "all_existing_and_future"
                    ? "border-primary bg-primary-subtle/35 font-medium"
                    : "border-border bg-secondary/30 text-muted-foreground",
                )}
              >
                Existentes y futuros
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setTicketParticipationScope("future_only")}
                className={cn(
                  "rounded-lg border p-2.5 text-left text-xs",
                  ticketParticipationScope === "future_only"
                    ? "border-primary bg-primary-subtle/35 font-medium"
                    : "border-border bg-secondary/30 text-muted-foreground",
                )}
              >
                Solo tickets futuros
              </button>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Guardando..." : isEditing ? "Guardar cambios" : "Añadir participante"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function ManagedParticipantDialog({
  open,
  onOpenChange,
  roomId,
  participant,
}: ManagedParticipantDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ManagedParticipantDialogInner
          key={participant?.id ?? "new"}
          onOpenChange={onOpenChange}
          roomId={roomId}
          participant={participant}
        />
      ) : null}
    </Dialog>
  );
}

interface LeaveOrRemoveParticipantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  participant: RoomParticipantSummary | null;
  targetStatus: "left" | "removed";
}

function LeaveOrRemoveParticipantDialogInner({
  onOpenChange,
  roomId,
  participant,
  targetStatus,
}: Omit<LeaveOrRemoveParticipantDialogProps, "open"> & { participant: RoomParticipantSummary }) {
  const router = useRouter();
  const dashboardCtx = useOptionalWorkspaceDashboard();
  const [strategy, setStrategy] = useState<LeftHandlingStrategy>("release_consumptions");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isRemoval = targetStatus === "removed";

  async function handleConfirm() {
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const result = await removeOrLeaveParticipantAction({
        roomId,
        participantId: participant.id,
        targetStatus,
        strategy,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      onOpenChange(false);
      if (result.data.selfLeft) {
        toast.success("Has salido de la sala");
        if (participant.participantKind === "guest") {
          router.push("/rooms/join");
        } else {
          if (dashboardCtx) {
            void dashboardCtx.refreshDashboard();
          }
          router.push("/dashboard");
        }
      } else {
        toast.success(`${participant.shortName} fue expulsado de la sala`);
      }
      router.refresh();
    } catch {
      setErrorMessage("Error de red al actualizar la participación.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <div className="flex items-center gap-2">
          <span className="bg-destructive-surface text-destructive flex size-8 items-center justify-center rounded-lg">
            {isRemoval ? (
              <UserMinus className="size-4" aria-hidden="true" />
            ) : (
              <LogOut className="size-4" aria-hidden="true" />
            )}
          </span>
          <DialogTitle className="font-display text-lg font-bold">
            {isRemoval ? `Expulsar a ${participant.displayName}` : "Salir de la sala"}
          </DialogTitle>
        </div>
        <DialogDescription>
          {isRemoval
            ? "El participante dejará de tener acceso a esta sala y no podrá volver a entrar automáticamente."
            : "Tu plaza pasará a estado inactivo y dejarás de acceder a esta sala salvo nueva entrada."}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        {errorMessage && (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <span className="text-foreground block text-xs font-semibold">
            Estrategia para consumos previos
          </span>
          {LEFT_STRATEGY_OPTIONS.map((option) => {
            const active = strategy === option.value;
            return (
              <button
                key={option.value}
                type="button"
                disabled={isSubmitting}
                onClick={() => setStrategy(option.value)}
                className={cn(
                  "w-full rounded-lg border p-3 text-left transition-all",
                  active
                    ? "border-primary bg-primary-subtle/35 ring-primary/25 ring-2"
                    : "border-border bg-secondary/35 hover:border-border-strong",
                )}
              >
                <div className="text-foreground text-xs font-semibold">{option.label}</div>
                <div className="text-muted-foreground mt-0.5 text-[11px]">{option.description}</div>
              </button>
            );
          })}
        </div>
      </div>

      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={() => onOpenChange(false)}
        >
          Cancelar
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={isSubmitting}
          onClick={() => void handleConfirm()}
        >
          {isSubmitting ? "Procesando..." : isRemoval ? "Confirmar expulsión" : "Confirmar salida"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function LeaveOrRemoveParticipantDialog({
  open,
  onOpenChange,
  roomId,
  participant,
  targetStatus,
}: LeaveOrRemoveParticipantDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && participant ? (
        <LeaveOrRemoveParticipantDialogInner
          key={`${participant.id}-${targetStatus}`}
          onOpenChange={onOpenChange}
          roomId={roomId}
          participant={participant}
          targetStatus={targetStatus}
        />
      ) : null}
    </Dialog>
  );
}

interface TransferHostDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  targetParticipant: RoomParticipantSummary | null;
}

function TransferHostDialogInner({
  onOpenChange,
  roomId,
  targetParticipant,
}: Omit<TransferHostDialogProps, "open"> & { targetParticipant: RoomParticipantSummary }) {
  const router = useRouter();
  const dashboardCtx = useOptionalWorkspaceDashboard();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleConfirm() {
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const result = await transferRoomHostAction({
        roomId,
        targetParticipantId: targetParticipant.id,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      toast.success(`Rol de anfitrión transferido a ${targetParticipant.displayName}`);
      onOpenChange(false);
      if (dashboardCtx) {
        void dashboardCtx.refreshDashboard();
      }
      router.refresh();
    } catch {
      setErrorMessage("Error de red al transferir el anfitrión.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <div className="flex items-center gap-2">
          <span className="bg-primary-subtle text-primary flex size-8 items-center justify-center rounded-lg">
            <Crown className="size-4" aria-hidden="true" />
          </span>
          <DialogTitle className="font-display text-lg font-bold">
            Transferir rol de anfitrión
          </DialogTitle>
        </div>
        <DialogDescription>
          Vas a ceder la administración de la sala a{" "}
          <strong className="text-foreground">{targetParticipant.displayName}</strong>.
        </DialogDescription>
      </DialogHeader>

      {errorMessage && (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <div className="border-border bg-secondary/45 text-muted-foreground rounded-xl border p-3.5 text-xs leading-relaxed">
        Pasarás a ser participante estándar. Solo el nuevo anfitrión podrá crear o revocar
        invitaciones, gestionar participantes administrados, bloquear/desbloquear la sala o volver a
        transferir el rol.
      </div>

      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={() => onOpenChange(false)}
        >
          Cancelar
        </Button>
        <Button type="button" disabled={isSubmitting} onClick={() => void handleConfirm()}>
          {isSubmitting ? "Transfiriendo..." : "Transferir anfitrión"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function TransferHostDialog({
  open,
  onOpenChange,
  roomId,
  targetParticipant,
}: TransferHostDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && targetParticipant ? (
        <TransferHostDialogInner
          key={targetParticipant.id}
          onOpenChange={onOpenChange}
          roomId={roomId}
          targetParticipant={targetParticipant}
        />
      ) : null}
    </Dialog>
  );
}
