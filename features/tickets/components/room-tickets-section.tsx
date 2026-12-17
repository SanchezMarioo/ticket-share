"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  Lock,
  PencilLine,
  Plus,
  ReceiptText,
  Sparkles,
  Trash2,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/state-feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { RoomDetailRecord, RoomParticipantSummary } from "@/features/rooms/types/room-domain";
import { isRoomMutableStatus } from "@/features/rooms/types/room-domain";
import {
  deleteTicketAction,
  runTicketOcrAction,
  setTicketStatusAction,
} from "@/features/tickets/actions/ticket.actions";
import { AdditionalConceptDialog } from "@/features/balances/components/additional-concept-dialog";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import { CreateTicketDialog } from "@/features/tickets/components/create-ticket-dialog";
import { TicketItemConsumptionRow } from "@/features/tickets/components/ticket-item-consumption-row";
import { TicketPhotoDialog } from "@/features/tickets/components/ticket-photo-dialog";
import { TicketReviewDialog } from "@/features/tickets/components/ticket-review-dialog";
import {
  TicketOcrBadge,
  TicketStatusBadge,
} from "@/features/tickets/components/ticket-status-badge";
import { filterVisibleTicketsForParticipant } from "@/features/tickets/services/ticket-service";
import {
  calculateTicketParticipantTaxBreakdown,
  formatVatPercentage,
} from "@/features/tickets/services/ticket-tax";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";
import { formatCents } from "@/lib/formatters";

interface RoomTicketsSectionProps {
  room: RoomDetailRecord;
  isHost: boolean;
  currentParticipant: RoomParticipantSummary;
  participants: readonly RoomParticipantSummary[];
  tickets: readonly TicketDetailSummary[];
  additionalConcepts?: readonly RoomAdditionalConceptDetail[];
}

export function RoomTicketsSection({
  room,
  isHost,
  currentParticipant,
  participants,
  tickets,
  additionalConcepts = [],
}: RoomTicketsSectionProps) {
  const router = useRouter();
  const isMutable = isRoomMutableStatus(room.status);
  const visibleTickets = filterVisibleTicketsForParticipant(tickets, isHost);

  const [createOpen, setCreateOpen] = useState(false);
  const [reviewTicketId, setReviewTicketId] = useState<string | null>(null);
  const [photoTicketId, setPhotoTicketId] = useState<string | null>(null);
  const [conceptTicketId, setConceptTicketId] = useState<string | null>(null);
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    ticket: TicketDetailSummary;
    consumptionsCount: number;
  } | null>(null);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadTargetTicketId, setUploadTargetTicketId] = useState<string | null>(null);

  const activeParticipants = participants.filter((p) => p.status === "active");
  const participantMap = new Map(participants.map((p) => [p.id, p]));

  const reviewTicket = reviewTicketId
    ? (visibleTickets.find((t) => t.id === reviewTicketId) ?? null)
    : null;
  const photoTicket = photoTicketId
    ? (visibleTickets.find((t) => t.id === photoTicketId) ?? null)
    : null;

  async function handleStatusTransition(
    ticket: TicketDetailSummary,
    targetStatus: "active" | "ready" | "locked",
  ) {
    if (busyTicketId) return;
    setBusyTicketId(ticket.id);
    try {
      const res = await setTicketStatusAction({
        roomId: room.id,
        ticketId: ticket.id,
        targetStatus,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Ticket "${ticket.title}" actualizado`);
      router.refresh();
    } catch {
      toast.error("Error de red al actualizar el estado del ticket.");
    } finally {
      setBusyTicketId(null);
    }
  }

  async function handleRequestDelete(ticket: TicketDetailSummary, confirm = false) {
    if (busyTicketId) return;
    setBusyTicketId(ticket.id);
    try {
      const res = await deleteTicketAction({
        roomId: room.id,
        ticketId: ticket.id,
        confirmWithConsumptions: confirm,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (!res.data.ok) {
        setDeleteConfirmState({
          ticket,
          consumptionsCount: res.data.consumptionsCount,
        });
        return;
      }
      setDeleteConfirmState(null);
      toast.success(
        res.data.releasedConsumptionsCount > 0
          ? `Ticket eliminado (se liberaron ${res.data.releasedConsumptionsCount} consumo(s))`
          : "Ticket eliminado",
      );
      router.refresh();
    } catch {
      toast.error("Error de red al eliminar el ticket.");
    } finally {
      setBusyTicketId(null);
    }
  }

  function triggerPhotoUpload(ticketId: string) {
    setUploadTargetTicketId(ticketId);
    uploadInputRef.current?.click();
  }

  async function handlePhotoFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const targetId = uploadTargetTicketId;
    event.target.value = "";
    setUploadTargetTicketId(null);

    if (!file || !targetId) return;

    setBusyTicketId(targetId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/rooms/${room.id}/tickets/${targetId}/photo`, {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !payload.ok) {
        toast.error(payload.error ?? "No se pudo adjuntar la fotografía.");
        return;
      }
      toast.success("Fotografía privada subida correctamente");
      router.refresh();
    } catch {
      toast.error("Error de red al subir la fotografía.");
    } finally {
      setBusyTicketId(null);
    }
  }

  async function handleRunOcr(ticket: TicketDetailSummary) {
    if (busyTicketId) return;
    setBusyTicketId(ticket.id);
    try {
      const res = await runTicketOcrAction({
        roomId: room.id,
        ticketId: ticket.id,
        replaceDraftItems: ticket.items.length === 0,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `OCR completado (${res.data.extractedItemsCount} línea(s) detectadas). Revisa antes de publicar.`,
      );
      setReviewTicketId(ticket.id);
      router.refresh();
    } catch {
      toast.error("Error de red al ejecutar el OCR.");
    } finally {
      setBusyTicketId(null);
    }
  }

  return (
    <div className="space-y-4">
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={handlePhotoFileSelected}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-foreground text-base font-bold">
            Tickets de la sala ({visibleTickets.length})
          </h2>
          <p className="text-muted-foreground text-xs">
            {isHost
              ? "Crea tickets manuales o con foto/OCR, revísalos antes de publicar y gestiona los productos."
              : "Consulta los tickets publicados y marca tus consumos. El sobrante se reparte automáticamente."}
          </p>
        </div>

        {isHost && isMutable && (
          <Button type="button" size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
            <Plus className="size-4" aria-hidden="true" />
            <span>Nuevo ticket</span>
          </Button>
        )}
      </div>

      {!isMutable && (
        <Alert>
          <Lock className="size-4" aria-hidden="true" />
          <AlertTitle>Sala en modo solo lectura</AlertTitle>
          <AlertDescription className="text-xs">
            La sala está {room.status}. Se pueden consultar los tickets publicados pero no modificar
            productos ni consumos.
          </AlertDescription>
        </Alert>
      )}

      {visibleTickets.length === 0 ? (
        <EmptyState
          title={
            isHost
              ? "Todavía no hay tickets en esta sala"
              : "Todavía no hay tickets publicados en esta sala"
          }
          description={
            isHost
              ? "Crea el primer ticket manualmente o sube una fotografía/PDF para procesarla con OCR."
              : "Cuando el anfitrión revise y publique un ticket aparecerá aquí para marcar tus consumos."
          }
          icon={<ReceiptText className="size-5" aria-hidden="true" />}
          action={
            isHost && isMutable ? (
              <Button type="button" onClick={() => setCreateOpen(true)} className="gap-1.5">
                <Plus className="size-4" aria-hidden="true" />
                <span>Crear primer ticket</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleTickets.map((ticket) => {
            const isBusy = busyTicketId === ticket.id;
            const currentEligible = ticket.eligibleParticipantIds.includes(currentParticipant.id);
            const eligibleParticipants = activeParticipants.filter((p) =>
              ticket.eligibleParticipantIds.includes(p.id),
            );
            const totalAssignedCount = ticket.items.reduce(
              (acc, item) => acc + item.consumptions.length,
              0,
            );
            const taxBreakdown = calculateTicketParticipantTaxBreakdown({
              roomId: room.id,
              ticket,
              activeParticipantIds: activeParticipants.map((p) => p.id),
            });
            const taxSummary = taxBreakdown.summary;
            const participantShareEntries = Object.values(taxBreakdown.shares);

            return (
              <div
                key={ticket.id}
                className="border-border bg-card/60 space-y-4 rounded-2xl border p-4 sm:p-5"
              >
                {/* Ticket header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-foreground text-base font-bold">
                        {ticket.title}
                      </h3>
                      <TicketStatusBadge status={ticket.status} />
                      <TicketOcrBadge status={ticket.ocrStatus} />
                    </div>

                    <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
                      {ticket.merchantName && <span>Comercio: {ticket.merchantName}</span>}
                      <span>
                        {taxSummary.pricesIncludeVat
                          ? "Subtotal (IVA incl.):"
                          : "Subtotal sin IVA:"}{" "}
                        {formatCents(taxSummary.itemsSubtotalCents, room.currency)}
                      </span>
                      {!taxSummary.pricesIncludeVat && (
                        <>
                          <span>
                            {taxSummary.vatPercentage !== null
                              ? `IVA (${formatVatPercentage(taxSummary.vatPercentage)}%):`
                              : "IVA:"}{" "}
                            {formatCents(taxSummary.vatAmountCents, room.currency)}
                          </span>
                          <span className="text-foreground font-semibold">
                            Total con IVA:{" "}
                            {formatCents(taxSummary.totalWithVatCents, room.currency)}
                          </span>
                        </>
                      )}
                      {ticket.declaredTotalCents !== null && (
                        <span>
                          Total impreso: {formatCents(ticket.declaredTotalCents, room.currency)}
                        </span>
                      )}
                      {taxSummary.declaredDiscrepancyCents !== null &&
                        taxSummary.declaredDiscrepancyCents !== 0 && (
                          <span className="text-destructive font-semibold">
                            Descuadre:{" "}
                            {formatCents(taxSummary.declaredDiscrepancyCents, room.currency)}
                          </span>
                        )}
                      <span>{ticket.items.length} línea(s)</span>
                    </div>
                  </div>

                  {/* Action toolbar */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ticket.hasPhoto && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setPhotoTicketId(ticket.id)}
                        className="h-8 gap-1.5 text-xs"
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                        <span>Ver foto</span>
                      </Button>
                    )}

                    {isHost && isMutable && ticket.status !== "locked" && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => triggerPhotoUpload(ticket.id)}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <Camera className="size-3.5" aria-hidden="true" />
                          <span>{ticket.hasPhoto ? "Cambiar foto" : "Subir foto"}</span>
                        </Button>

                        {ticket.hasPhoto && ticket.status !== "ocr_processing" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void handleRunOcr(ticket)}
                            className="h-8 gap-1.5 text-xs"
                          >
                            <Sparkles className="size-3.5" aria-hidden="true" />
                            <span>OCR</span>
                          </Button>
                        )}

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy || ticket.status === "ocr_processing"}
                          onClick={() => setReviewTicketId(ticket.id)}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <PencilLine className="size-3.5" aria-hidden="true" />
                          <span>{ticket.status === "draft" ? "Revisar y publicar" : "Editar"}</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy || ticket.status === "ocr_processing"}
                          onClick={() => setConceptTicketId(ticket.id)}
                          className="h-8 gap-1 text-xs"
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                          <span>Concepto</span>
                        </Button>
                      </>
                    )}

                    {isHost &&
                      isMutable &&
                      ticket.status === "draft" &&
                      ticket.items.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleStatusTransition(ticket, "active")}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          <span>Publicar</span>
                        </Button>
                      )}

                    {isHost && isMutable && ticket.status === "active" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isBusy}
                        onClick={() => void handleStatusTransition(ticket, "ready")}
                        className="h-8 gap-1.5 text-xs"
                      >
                        <CheckCircle2 className="size-3.5" aria-hidden="true" />
                        <span>Marcar listo</span>
                      </Button>
                    )}

                    {isHost &&
                      isMutable &&
                      (ticket.status === "ready" || ticket.status === "locked") && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void handleStatusTransition(ticket, "active")}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <Unlock className="size-3.5" aria-hidden="true" />
                          <span>Reabrir consumos</span>
                        </Button>
                      )}

                    {isHost && isMutable && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => void handleRequestDelete(ticket, false)}
                        className="text-destructive hover:text-destructive h-8 gap-1 px-2 text-xs"
                        title={
                          totalAssignedCount > 0
                            ? `Eliminar ticket (${totalAssignedCount} consumo(s) asignados)`
                            : "Eliminar ticket"
                        }
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Host-only draft/OCR alert */}
                {isHost && (ticket.status === "draft" || ticket.status === "ocr_processing") && (
                  <Alert>
                    <AlertTitle className="text-xs font-semibold">
                      Borrador visible solo para ti (anfitrión)
                    </AlertTitle>
                    <AlertDescription className="text-xs">
                      Los participantes y los invitados todavía no ven este ticket. Revisa los
                      productos y pulsa «Publicar» cuando esté listo.
                    </AlertDescription>
                  </Alert>
                )}

                {/* Non-active published ticket notice */}
                {(ticket.status === "ready" || ticket.status === "locked") && (
                  <div className="border-border bg-secondary/35 text-muted-foreground rounded-lg border px-3 py-2 text-xs">
                    {ticket.status === "ready"
                      ? "Este ticket está marcado como listo. Se pueden consultar los productos y consumos, pero ya no admite cambios."
                      : "Este ticket está bloqueado para cambios."}
                  </div>
                )}

                {!currentEligible && ticket.status === "active" && (
                  <div className="border-border bg-secondary/35 text-muted-foreground rounded-lg border px-3 py-2 text-xs">
                    Tu alcance de participación actual no incluye consumos en este ticket.
                  </div>
                )}

                {/* Tax mode & additional concepts */}
                {(ticket.concepts.length > 0 || !taxSummary.pricesIncludeVat) && (
                  <div className="flex flex-wrap gap-1.5">
                    {!taxSummary.pricesIncludeVat && (
                      <Badge variant="secondary" className="text-[11px]">
                        Precios sin IVA
                      </Badge>
                    )}
                    {ticket.concepts.map((concept) => (
                      <Badge key={concept.id} variant="outline" className="font-mono text-[11px]">
                        {concept.label}: {concept.conceptType === "discount" ? "-" : "+"}
                        {formatCents(concept.amountCents, room.currency)} ·{" "}
                        {concept.distributionMethod === "equal"
                          ? "igualitario"
                          : concept.distributionMethod === "manual"
                            ? "manual"
                            : "proporcional"}
                      </Badge>
                    ))}
                  </div>
                )}

                {/* Proportional per-participant breakdown for published/active tickets */}
                {participantShareEntries.length > 0 &&
                  (!taxSummary.pricesIncludeVat || ticket.concepts.length > 0) && (
                    <details className="border-border bg-secondary/20 rounded-xl border px-3 py-2 text-xs">
                      <summary className="text-foreground cursor-pointer font-semibold">
                        Reparto proporcional de productos e IVA por participante
                      </summary>
                      <div className="mt-2 space-y-1.5">
                        {participantShareEntries.map((share) => {
                          const participant = participantMap.get(share.participantId);
                          return (
                            <div
                              key={share.participantId}
                              className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]"
                            >
                              <span className="text-foreground font-sans font-medium">
                                {participant?.displayName ?? "Participante"}
                              </span>
                              <span className="text-muted-foreground">
                                Productos: {formatCents(share.itemsTotalCents, room.currency)} ·
                                IVA: {formatCents(share.vatShareCents, room.currency)}
                                {share.otherConceptsNetCents !== 0 &&
                                  ` · Conceptos: ${share.otherConceptsNetCents > 0 ? "+" : ""}${formatCents(share.otherConceptsNetCents, room.currency)}`}{" "}
                                ·{" "}
                                <strong className="text-foreground">
                                  Total: {formatCents(share.totalDueCents, room.currency)}
                                </strong>
                              </span>
                            </div>
                          );
                        })}
                        {taxBreakdown.unassignedItemsCents > 0 && (
                          <p className="text-muted-foreground text-[11px]">
                            Sin asignar en productos:{" "}
                            {formatCents(taxBreakdown.unassignedItemsCents, room.currency)}
                          </p>
                        )}
                      </div>
                    </details>
                  )}

                {/* Items list */}
                {ticket.items.length === 0 ? (
                  <p className="border-border text-muted-foreground rounded-xl border border-dashed p-4 text-center text-xs">
                    Este ticket todavía no tiene líneas de producto. Pulsa «Revisar y publicar» para
                    añadir productos o analizar la fotografía con OCR.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {ticket.items.map((item) => (
                      <TicketItemConsumptionRow
                        key={item.id}
                        roomId={room.id}
                        currency={room.currency}
                        ticketStatus={ticket.status}
                        isRoomMutable={isMutable}
                        isHost={isHost}
                        currentParticipantId={currentParticipant.id}
                        currentParticipantEligible={currentEligible}
                        eligibleParticipants={eligibleParticipants}
                        participantNameMap={participantMap}
                        item={item}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Dialogs */}
      {isHost && isMutable && (
        <CreateTicketDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          roomId={room.id}
          currency={room.currency}
          onCreatedForReview={(ticketId) => setReviewTicketId(ticketId)}
        />
      )}

      {isHost && reviewTicket && (
        <TicketReviewDialog
          open={Boolean(reviewTicket)}
          onOpenChange={(next) => {
            if (!next) setReviewTicketId(null);
          }}
          roomId={room.id}
          currency={room.currency}
          ticket={reviewTicket}
        />
      )}

      {isHost && isMutable && (
        <AdditionalConceptDialog
          open={Boolean(conceptTicketId)}
          onOpenChange={(next) => {
            if (!next) setConceptTicketId(null);
          }}
          roomId={room.id}
          currency={room.currency}
          participants={participants}
          tickets={tickets}
          existingConcepts={additionalConcepts}
          defaultTicketId={conceptTicketId}
        />
      )}

      {photoTicket && (
        <TicketPhotoDialog
          open={Boolean(photoTicket)}
          onOpenChange={(next) => {
            if (!next) setPhotoTicketId(null);
          }}
          roomId={room.id}
          ticket={photoTicket}
        />
      )}

      {deleteConfirmState && (
        <Dialog
          open={Boolean(deleteConfirmState)}
          onOpenChange={(next) => {
            if (!next) setDeleteConfirmState(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <AlertTriangle className="text-destructive size-4" aria-hidden="true" />
                <span>Confirmar eliminación del ticket</span>
              </DialogTitle>
              <DialogDescription>
                El ticket «{deleteConfirmState.ticket.title}» ya tiene{" "}
                <strong>{deleteConfirmState.consumptionsCount} consumo(s) registrado(s)</strong>. Si
                lo eliminas, se borrarán sus productos y se liberarán esos consumos de forma
                transaccional.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteConfirmState(null)}
                disabled={busyTicketId === deleteConfirmState.ticket.id}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busyTicketId === deleteConfirmState.ticket.id}
                onClick={() => void handleRequestDelete(deleteConfirmState.ticket, true)}
              >
                Eliminar ticket y consumos
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
