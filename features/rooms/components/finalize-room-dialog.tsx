"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Lock, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ProvisionalRoomBalanceData } from "@/features/balances/services/provisional-balance";
import { finalizeRoomAction } from "@/features/rooms/actions/room.actions";
import type { RoomDetailRecord, RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { formatCents } from "@/lib/formatters";

interface FinalizeRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: RoomDetailRecord;
  participants: readonly RoomParticipantSummary[];
  provisionalBalance: ProvisionalRoomBalanceData;
  pendingIdentityConflictsCount: number;
}

export function FinalizeRoomDialog({
  open,
  onOpenChange,
  room,
  participants,
  provisionalBalance,
  pendingIdentityConflictsCount,
}: FinalizeRoomDialogProps) {
  const router = useRouter();
  const [acknowledged, setAcknowledged] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeParticipants = participants.filter((p) => p.status === "active");
  const confirmedCount = activeParticipants.filter(
    (p) => p.confirmationStatus === "confirmed",
  ).length;
  const invalidatedParticipants = activeParticipants.filter(
    (p) => p.confirmationStatus === "pending" && Boolean(p.confirmationInvalidatedAt),
  );
  const pendingParticipants = activeParticipants.filter((p) => p.confirmationStatus === "pending");

  const hasDraftBlockers = provisionalBalance.hiddenDraftTicketsCount > 0;
  const hasConflictBlockers = pendingIdentityConflictsCount > 0;
  const hasReconciliationMismatch = provisionalBalance.balance.reconciliationDeltaCents !== 0;
  const canFinalize =
    acknowledged && !hasDraftBlockers && !hasConflictBlockers && !hasReconciliationMismatch;

  async function handleConfirmFinalize() {
    if (!canFinalize || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await finalizeRoomAction(room.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success("Sala finalizada definitivamente. Snapshots históricos generados.");
      onOpenChange(false);
      router.push(`/rooms/${room.id}/balance`);
      router.refresh();
    } catch {
      toast.error("Error de red al finalizar la sala.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isSubmitting) {
          if (!nextOpen) {
            setAcknowledged(false);
          }
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2 text-lg">
            <Lock className="text-primary size-4" aria-hidden="true" />
            <span>Finalizar sala definitivamente</span>
          </DialogTitle>
          <DialogDescription>
            Al finalizar <strong>{room.name}</strong> se calcularán y guardarán los balances
            definitivos en snapshots inmutables en PostgreSQL.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1 text-xs">
          {/* Provisional balance summary */}
          <div className="border-border bg-secondary/25 space-y-2 rounded-xl border p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-mono uppercase">Balance provisional</span>
              <Badge variant="outline" className="font-mono text-[11px]">
                {provisionalBalance.publishedTicketsCount} ticket(s) publicados
              </Badge>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-display text-foreground text-xl font-extrabold">
                {formatCents(provisionalBalance.balance.roomGrandTotalCents, room.currency)}
              </span>
              <span className="text-muted-foreground font-mono">
                {provisionalBalance.balance.reconciliationDeltaCents === 0
                  ? "Cuadre exacto (Δ 0)"
                  : `Descuadre detectado (${provisionalBalance.balance.reconciliationDeltaCents})`}
              </span>
            </div>
          </div>

          {/* Confirmations status */}
          <div className="border-border space-y-2 rounded-xl border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-foreground font-semibold">Estado de confirmaciones</span>
              <span className="font-mono">
                {confirmedCount} / {activeParticipants.length} confirmados
              </span>
            </div>

            {pendingParticipants.length === 0 ? (
              <p className="text-emerald-700 flex items-center gap-1.5 dark:text-emerald-400">
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Todos los participantes activos han marcado «He terminado».</span>
              </p>
            ) : (
              <div className="space-y-1.5">
                <p className="text-muted-foreground">
                  Pendientes ({pendingParticipants.length}):{" "}
                  <strong className="text-foreground">
                    {pendingParticipants.map((p) => p.displayName).join(", ")}
                  </strong>
                  .
                </p>
                {invalidatedParticipants.length > 0 && (
                  <p className="text-amber-700 dark:text-amber-300">
                    De ellos, {invalidatedParticipants.length} cambiaron consumos después de
                    confirmar ({invalidatedParticipants.map((p) => p.displayName).join(", ")}).
                  </p>
                )}
                <p className="text-muted-foreground">
                  Puedes finalizar la sala aunque queden participantes pendientes.
                </p>
              </div>
            )}
          </div>

          {/* Blockers */}
          {hasDraftBlockers && (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" aria-hidden="true" />
              <AlertTitle className="text-xs font-semibold">
                Hay {provisionalBalance.hiddenDraftTicketsCount} ticket(s) en borrador u OCR
              </AlertTitle>
              <AlertDescription className="text-xs">
                Publica o elimina los borradores pendientes antes de cerrar para que coincidan con
                el balance compartido por todos los participantes.
              </AlertDescription>
            </Alert>
          )}

          {hasConflictBlockers && (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" aria-hidden="true" />
              <AlertTitle className="text-xs font-semibold">
                Conflictos de identidad pendientes ({pendingIdentityConflictsCount})
              </AlertTitle>
              <AlertDescription className="text-xs">
                Resuelve los conflictos de identidad de invitados pendientes antes de finalizar.
              </AlertDescription>
            </Alert>
          )}

          {/* Irreversible warning */}
          <Alert>
            <ShieldAlert className="size-4" aria-hidden="true" />
            <AlertTitle className="text-xs font-semibold">Acción irreversible</AlertTitle>
            <AlertDescription className="text-xs">
              Una vez finalizada, la sala no podrá reabrirse ni aceptará cambios en consumos,
              tickets, productos o conceptos. El balance definitivo quedará congelado como
              historial.
            </AlertDescription>
          </Alert>

          <label className="border-border bg-background flex cursor-pointer items-start gap-2.5 rounded-xl border p-3">
            <input
              type="checkbox"
              className="mt-0.5 size-4 rounded border"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              disabled={isSubmitting}
            />
            <span className="text-foreground text-xs leading-relaxed">
              Confirmo que quiero cerrar <strong>{room.name}</strong> y generar los snapshots
              definitivos de forma irreversible.
            </span>
          </label>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!canFinalize || isSubmitting}
            onClick={() => void handleConfirmFinalize()}
            className="gap-1.5"
          >
            <Lock className="size-3.5" aria-hidden="true" />
            <span>{isSubmitting ? "Finalizando..." : "Confirmar y finalizar sala"}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
