"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Divide,
  Eraser,
  Plus,
  ReceiptText,
  Scale,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import {
  ComandaStamp,
  ThermalLeader,
  TicketDivider,
  TicketShell,
} from "@/components/brand/ticket-motifs";
import { MoneyDisplay } from "@/components/shared/money-display";
import {
  PARTICIPANT_SOFT_BADGE_CLASS,
  ParticipantAvatar,
} from "@/components/shared/participant-avatar";
import { ProgressIndicator } from "@/components/shared/progress-indicator";
import { QuantityStepper } from "@/components/shared/quantity-stepper";
import { EmptyState, ErrorState } from "@/components/shared/state-feedback";
import { PendingUnitsBadge, RoomStatusBadge, StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDemoWorkspace } from "@/features/rooms/context/demo-workspace-context";
import {
  computeRoomBalancePreview,
  formatCents,
  formatQuantity,
  summarizeProductAllocation,
  summarizeRoom,
  summarizeTicket,
} from "@/features/rooms/services/room-preview";
import type { RoomStatus } from "@/features/rooms/types/demo-room";
import { cn } from "@/lib/utils";

type ProductFilter = "todos" | "pendientes" | "mios";

function RoomLoadingSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando sala">
      <div className="border-border bg-card space-y-3 rounded-2xl border p-5">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
        <div className="flex gap-2 pt-2">
          {[1, 2, 3, 4].map((idx) => (
            <Skeleton key={idx} className="h-12 w-32 rounded-xl" />
          ))}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
        <div className="space-y-3 lg:col-span-8">
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function RoomWorkspaceView({ roomId }: { roomId: string }) {
  const {
    user,
    uiMode,
    setUiMode,
    getRoomById,
    updateProductConsumption,
    toggleParticipantFinished,
    setRoomStatus,
    addSimulatedTicket,
  } = useDemoWorkspace();

  const room = getRoomById(roomId);

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [activeParticipantId, setActiveParticipantId] = useState<string>(user.id);
  const [expandedProductIds, setExpandedProductIds] = useState<Record<string, boolean>>({});
  const [productFilter, setProductFilter] = useState<ProductFilter>("todos");
  const [searchQuery, setSearchQuery] = useState("");
  const [addTicketOpen, setAddTicketOpen] = useState(false);

  const [newTicketTitle, setNewTicketTitle] = useState("");
  const [newTicketMerchant, setNewTicketMerchant] = useState("");
  const [newTicketItemName, setNewTicketItemName] = useState("");
  const [newTicketQty, setNewTicketQty] = useState("2");
  const [newTicketPrice, setNewTicketPrice] = useState("4.50");
  const [ticketFormError, setTicketFormError] = useState<string | null>(null);

  const activeTicket = useMemo(() => {
    if (!room || room.tickets.length === 0) return undefined;
    return room.tickets.find((t) => t.id === selectedTicketId) ?? room.tickets[0];
  }, [room, selectedTicketId]);

  const activeParticipant = useMemo(() => {
    if (!room) return undefined;
    return room.participants.find((p) => p.id === activeParticipantId) ?? room.participants[0];
  }, [room, activeParticipantId]);

  const roomSummary = useMemo(() => (room ? summarizeRoom(room) : null), [room]);
  const balancePreview = useMemo(() => (room ? computeRoomBalancePreview(room) : null), [room]);

  const filteredProducts = useMemo(() => {
    if (!activeTicket || !activeParticipant) return [];
    const q = searchQuery.trim().toLowerCase();

    return activeTicket.products.filter((product) => {
      const allocation = summarizeProductAllocation(product);
      const participantQty = product.consumptions[activeParticipant.id] ?? 0;

      const matchesSearch =
        !q || product.name.toLowerCase().includes(q) || product.category.toLowerCase().includes(q);

      const matchesFilter =
        productFilter === "todos" ||
        (productFilter === "pendientes" && allocation.pendingUnits > 0) ||
        (productFilter === "mios" && participantQty > 0);

      return matchesSearch && matchesFilter;
    });
  }, [activeTicket, activeParticipant, searchQuery, productFilter]);

  if (uiMode === "loading") {
    return <RoomLoadingSkeleton />;
  }

  if (uiMode === "error") {
    return (
      <ErrorState
        title="No hemos podido sincronizar la sala"
        description="Simulación de error de red al cargar los tickets y consumos de esta sala."
        action={
          <Button type="button" onClick={() => setUiMode("normal")}>
            Reintentar carga
          </Button>
        }
      />
    );
  }

  if (!room) {
    return (
      <EmptyState
        title="No encontramos esta sala en la sesión"
        description="Las salas nuevas creadas en el prototipo viven solo en la sesión actual del navegador. Puedes volver al dashboard o entrar en la sala de ejemplo."
        action={
          <>
            <Button asChild>
              <Link href="/rooms/cena-viernes">Abrir sala de ejemplo</Link>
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
        title={`"${room.name}" aún no tiene tickets`}
        description="Este es el estado vacío de una sala recién creada. Añade un ticket simulado o restaura la vista normal."
        action={
          <>
            <Button type="button" onClick={() => setAddTicketOpen(true)}>
              Añadir ticket simulado
            </Button>
            <Button type="button" variant="outline" onClick={() => setUiMode("normal")}>
              Restaurar vista normal
            </Button>
          </>
        }
      />
    );
  }

  const activeTicketSummary = activeTicket ? summarizeTicket(activeTicket) : null;
  const activeParticipantBalance = balancePreview?.participants.find(
    (item) => item.participant.id === activeParticipant?.id,
  );

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      toast.success(`Código ${room.code} copiado al portapapeles`);
    } catch {
      toast.info(`Código de la sala: ${room.code}`);
    }
  };

  const handleToggleProductExpand = (productId: string) => {
    setExpandedProductIds((prev) => ({
      ...prev,
      [productId]: !prev[productId],
    }));
  };

  const handleUpdateConsumption = (
    ticketId: string,
    productId: string,
    participantId: string,
    nextQty: number,
  ) => {
    const res = updateProductConsumption(room.id, ticketId, productId, participantId, nextQty);
    if (!res.ok && res.reason) {
      toast.error(res.reason);
    }
  };

  const handleSplitEqually = (ticketId: string, productId: string, totalQty: number) => {
    const count = room.participants.length;
    if (count === 0) return;

    const rawEach = totalQty / count;
    const roundedEach = Math.floor(rawEach * 100) / 100;
    let remaining = Math.round((totalQty - roundedEach * count) * 100) / 100;

    for (const participant of room.participants) {
      const bonus = remaining >= 0.01 ? 0.01 : 0;
      const qty = Math.round((roundedEach + bonus) * 100) / 100;
      if (bonus > 0) {
        remaining = Math.round((remaining - 0.01) * 100) / 100;
      }
      updateProductConsumption(room.id, ticketId, productId, participant.id, qty);
    }

    toast.success("Producto repartido a partes iguales entre el grupo");
  };

  const handleClearProduct = (ticketId: string, productId: string) => {
    for (const participant of room.participants) {
      updateProductConsumption(room.id, ticketId, productId, participant.id, 0);
    }
    toast.info("Asignaciones del producto reiniciadas");
  };

  const handleStatusChange = (status: RoomStatus) => {
    setRoomStatus(room.id, status);
    const label =
      status === "en_curso"
        ? "En curso"
        : status === "pendiente_revision"
          ? "Pendiente"
          : "Completada";
    toast.success(`Estado de la sala cambiado a "${label}"`);
  };

  const handleCreateSimulatedTicket = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedQty = Number.parseFloat(newTicketQty.replace(",", "."));
    const parsedPrice = Number.parseFloat(newTicketPrice.replace(",", "."));

    if (newTicketTitle.trim().length < 2 || newTicketItemName.trim().length < 2) {
      setTicketFormError("Indica un nombre para el ticket y al menos un producto.");
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setTicketFormError("La cantidad debe ser mayor que cero.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setTicketFormError("Introduce un precio unitario válido en euros.");
      return;
    }

    const createdId = addSimulatedTicket(room.id, {
      title: newTicketTitle,
      merchant: newTicketMerchant || newTicketTitle,
      itemName: newTicketItemName,
      quantity: Math.round(parsedQty * 100) / 100,
      priceCents: Math.round(parsedPrice * 100),
    });

    setSelectedTicketId(createdId);
    setAddTicketOpen(false);
    setNewTicketTitle("");
    setNewTicketMerchant("");
    setNewTicketItemName("");
    setNewTicketQty("2");
    setNewTicketPrice("4.50");
    setTicketFormError(null);
    toast.success("Ticket simulado añadido a la mesa");
  };

  return (
    <div className="space-y-6">
      {/* Room Header Operations Banner */}
      <section className="border-border bg-card shadow-[var(--shadow-paper)] min-w-0 space-y-4 rounded-2xl border p-4 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/dashboard"
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 font-mono text-xs font-medium transition-colors"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                <span>Dashboard</span>
              </Link>
              <span className="text-border-strong font-mono text-xs">/</span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="border-ink/25 bg-ink-soft text-ink hover:border-primary inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-xs font-semibold transition-colors"
                title="Copiar código de sala"
              >
                <span>{room.code}</span>
                <Copy className="size-3 opacity-70" aria-hidden="true" />
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1 rounded-md outline-none focus-visible:ring-2"
                    title="Cambiar estado visual de la sala"
                  >
                    <RoomStatusBadge status={room.status} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onSelect={() => handleStatusChange("en_curso")}>
                    En curso
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => handleStatusChange("pendiente_revision")}>
                    Pendiente
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => handleStatusChange("completada")}>
                    Completada
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <h1 className="font-display text-foreground text-2xl font-extrabold tracking-tight sm:text-3xl">
              {room.name}
            </h1>
            <p className="text-muted-foreground text-sm">{room.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAddTicketOpen(true)}
              className="bg-background border-border-strong h-10 flex-1 gap-1.5 sm:flex-none"
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>Añadir ticket</span>
            </Button>

            <Button asChild className="h-10 flex-1 gap-1.5 font-semibold sm:flex-none">
              <Link href={`/rooms/${room.id}/balance`}>
                <Scale className="size-4" aria-hidden="true" />
                <span>Ver balance</span>
              </Link>
            </Button>
          </div>
        </div>

        {/* Room Progress & Totals */}
        {roomSummary && (
          <div className="border-border grid gap-4 border-t border-dashed pt-4 sm:grid-cols-3 sm:items-center">
            <div className="sm:col-span-2">
              <ProgressIndicator
                value={roomSummary.progressPercent}
                label={`Progreso de la mesa · ${roomSummary.finishedParticipantsCount}/${room.participants.length} personas listas`}
                summaryText={`${formatQuantity(roomSummary.assignedUnits)}/${formatQuantity(roomSummary.totalUnits)} uds (${roomSummary.progressPercent}%)`}
                tone={roomSummary.progressPercent === 100 ? "success" : "primary"}
              />
            </div>

            <div className="bg-ink text-ink-foreground flex items-center justify-between rounded-xl px-4 py-2.5 sm:flex-col sm:items-end sm:justify-center">
              <span className="text-ink-foreground/75 font-mono text-[10px] font-semibold tracking-wider uppercase">
                Total de la sala
              </span>
              <span className="tabular-amount font-mono text-lg font-bold">
                {formatCents(roomSummary.roomGrandTotalCents)}
              </span>
            </div>
          </div>
        )}

        {/* Participants Interactive Roster */}
        <div className="border-border space-y-2.5 border-t border-dashed pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground font-mono text-[11px] font-semibold tracking-wider uppercase">
              Comensales (pulsa para marcar como esa persona)
            </p>
            {activeParticipant && (
              <Button
                type="button"
                size="xs"
                variant={activeParticipant.isFinished ? "outline" : "default"}
                onClick={() => {
                  toggleParticipantFinished(room.id, activeParticipant.id);
                  toast.success(
                    activeParticipant.isFinished
                      ? `${activeParticipant.shortName} vuelve a estar marcando`
                      : `${activeParticipant.shortName} ha marcado su parte como terminada`,
                  );
                }}
                className="h-7 gap-1 font-mono text-[11px]"
              >
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                <span>
                  {activeParticipant.isFinished
                    ? `${activeParticipant.shortName}: Listo (reabrir)`
                    : `Marcar terminado (${activeParticipant.shortName})`}
                </span>
              </Button>
            )}
          </div>

          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {room.participants.map((participant) => {
              const selected = activeParticipant?.id === participant.id;
              const pBalance = balancePreview?.participants.find(
                (item) => item.participant.id === participant.id,
              );

              return (
                <button
                  key={participant.id}
                  type="button"
                  onClick={() => setActiveParticipantId(participant.id)}
                  className={cn(
                    "flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all",
                    selected
                      ? "border-primary bg-primary-subtle/70 shadow-[var(--shadow-subtle)]"
                      : "border-border bg-background hover:bg-secondary/65",
                  )}
                >
                  <ParticipantAvatar
                    participant={participant}
                    size="sm"
                    showFinishedBadge
                    selected={selected}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-foreground text-xs font-semibold">
                        {participant.shortName}
                      </span>
                      {participant.isFinished ? (
                        <span className="text-success inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold uppercase">
                          <Check className="size-2.5 stroke-[3]" aria-hidden="true" />
                          Listo
                        </span>
                      ) : (
                        <span className="text-muted-foreground font-mono text-[10px]">
                          Marcando
                        </span>
                      )}
                    </div>
                    <MoneyDisplay
                      cents={pBalance?.totalCents ?? 0}
                      tone={selected ? "primary" : "muted"}
                      className="text-xs"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Workspace Split: Tickets Stubs + Active Ticket Sheet */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Ticket Selector (Horizontal on mobile/tablet, Stub Column on desktop) */}
        <aside aria-label="Selector de tickets" className="min-w-0 space-y-3 lg:col-span-4">
          <div className="flex items-center justify-between">
            <h2 className="font-mono text-foreground text-xs font-semibold tracking-wider uppercase">
              Comandas ({room.tickets.length})
            </h2>
            <span className="text-muted-foreground text-xs">Selecciona una</span>
          </div>

          {/* Mobile / Tablet horizontal tickets strip */}
          <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 lg:hidden">
            {room.tickets.map((ticket, index) => {
              const tSummary = summarizeTicket(ticket);
              const isSelected = activeTicket?.id === ticket.id;
              return (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => setSelectedTicketId(ticket.id)}
                  className={cn(
                    "w-60 shrink-0 cursor-pointer space-y-2 rounded-xl border p-3 text-left transition-colors",
                    isSelected
                      ? "border-ink bg-card ring-ink/15 ring-2"
                      : "border-border bg-card hover:bg-secondary/45",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-muted-foreground font-mono text-[10px] font-semibold">
                        TKT-0{index + 1}
                      </span>
                      <p className="font-display text-foreground truncate text-sm font-bold">
                        {ticket.title}
                      </p>
                      <p className="text-muted-foreground truncate font-mono text-[11px]">
                        {ticket.dateLabel}
                      </p>
                    </div>
                    <MoneyDisplay cents={tSummary.ticketGrandTotalCents} className="text-xs" />
                  </div>
                  <ProgressIndicator
                    value={tSummary.progressPercent}
                    label={`${formatQuantity(tSummary.assignedUnits)}/${formatQuantity(tSummary.totalUnits)} uds`}
                    summaryText={`${tSummary.progressPercent}%`}
                    tone={tSummary.pendingUnits === 0 ? "success" : "primary"}
                  />
                </button>
              );
            })}
          </div>

          {/* Desktop vertical ticket stubs */}
          <div className="hidden space-y-2.5 lg:block">
            {room.tickets.map((ticket, index) => {
              const tSummary = summarizeTicket(ticket);
              const isSelected = activeTicket?.id === ticket.id;
              return (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => setSelectedTicketId(ticket.id)}
                  className={cn(
                    "w-full cursor-pointer space-y-2.5 rounded-xl border p-3.5 text-left transition-all",
                    isSelected
                      ? "border-ink bg-card border-l-primary border-l-4 shadow-[var(--shadow-paper)]"
                      : "border-border bg-card/85 hover:bg-card",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-muted-foreground font-mono text-[10px] font-semibold">
                        TKT-0{index + 1} · {ticket.dateLabel}
                      </span>
                      <p className="font-display text-foreground truncate text-base font-bold">
                        {ticket.title}
                      </p>
                      <p className="text-muted-foreground truncate text-xs">{ticket.merchant}</p>
                    </div>
                    <MoneyDisplay cents={tSummary.ticketGrandTotalCents} className="text-sm" />
                  </div>

                  <ProgressIndicator
                    value={tSummary.progressPercent}
                    label={`${ticket.products.length} ${ticket.products.length === 1 ? "producto" : "productos"} · ${formatQuantity(tSummary.pendingUnits)} pend.`}
                    summaryText={`${tSummary.progressPercent}%`}
                    tone={tSummary.pendingUnits === 0 ? "success" : "primary"}
                  />
                </button>
              );
            })}

            {activeParticipant && activeParticipantBalance && (
              <TicketShell perforatedBottom contentClassName="p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-primary font-mono text-[11px] font-semibold uppercase">
                    Parte de {activeParticipant.shortName}
                  </span>
                  <ComandaStamp
                    label={activeParticipant.isFinished ? "Listo" : "Marcando"}
                    tone={activeParticipant.isFinished ? "success" : "warning"}
                  />
                </div>
                <TicketDivider />
                <ThermalLeader
                  label="Total estimado en sala"
                  value={formatCents(activeParticipantBalance.totalCents)}
                  highlight
                />
                <Button asChild size="sm" className="mt-3 w-full gap-1.5 font-semibold">
                  <Link href={`/rooms/${room.id}/balance`}>
                    <Scale className="size-3.5" aria-hidden="true" />
                    <span>Ver desglose completo</span>
                  </Link>
                </Button>
              </TicketShell>
            )}
          </div>
        </aside>

        {/* Active Ticket Paper Sheet */}
        <section
          aria-label="Productos del ticket seleccionado"
          className="min-w-0 space-y-4 lg:col-span-8"
        >
          {activeTicket && activeTicketSummary ? (
            <TicketShell perforatedTop perforatedBottom contentClassName="p-4 sm:p-6">
              {/* Ticket Header */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-foreground text-xl font-bold sm:text-2xl">
                      {activeTicket.title}
                    </h2>
                    <PendingUnitsBadge pendingUnits={activeTicketSummary.pendingUnits} />
                  </div>
                  <p className="text-muted-foreground font-mono text-xs">
                    {activeTicket.merchant} · {activeTicket.dateLabel}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-0.5">
                  <span className="text-muted-foreground font-mono text-[11px] uppercase">
                    Total ticket
                  </span>
                  <MoneyDisplay
                    cents={activeTicketSummary.ticketGrandTotalCents}
                    className="text-xl"
                  />
                </div>
              </div>

              {/* Ticket Quantitative Ledger Strip */}
              <div className="bg-secondary/60 border-border mt-4 grid grid-cols-3 gap-2 rounded-xl border p-2.5 text-center sm:p-3">
                <div>
                  <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                    Consumidas
                  </p>
                  <p className="tabular-amount text-foreground font-mono text-sm font-bold">
                    {formatQuantity(activeTicketSummary.totalUnits)} uds
                  </p>
                </div>
                <div className="border-border border-x border-dashed">
                  <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                    Asignadas
                  </p>
                  <p className="tabular-amount text-success font-mono text-sm font-bold">
                    {formatQuantity(activeTicketSummary.assignedUnits)} uds
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                    Pendientes
                  </p>
                  <p
                    className={cn(
                      "tabular-amount font-mono text-sm font-bold",
                      activeTicketSummary.pendingUnits > 0 ? "text-warning" : "text-success",
                    )}
                  >
                    {formatQuantity(activeTicketSummary.pendingUnits)} uds
                  </p>
                </div>
              </div>

              {/* Filter & Search Bar */}
              <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <Tabs
                  value={productFilter}
                  onValueChange={(value) => setProductFilter(value as ProductFilter)}
                >
                  <TabsList className="h-auto w-full flex-wrap justify-start gap-1.5 bg-transparent p-0 sm:w-auto">
                    <TabsTrigger
                      value="todos"
                      className="border-border bg-background data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1 font-mono text-xs"
                    >
                      Todos ({activeTicket.products.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="pendientes"
                      className="border-border bg-background data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1 font-mono text-xs"
                    >
                      Pendientes
                    </TabsTrigger>
                    <TabsTrigger
                      value="mios"
                      className="border-border bg-background data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-ink-foreground flex-none rounded-md border px-3 py-1 font-mono text-xs"
                    >
                      De {activeParticipant?.shortName.split(" ")[0] ?? "Mario"}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                <div className="relative w-full sm:w-52">
                  <Search
                    className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <Input
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Filtrar líneas..."
                    className="bg-background h-9 pl-8 text-xs"
                  />
                </div>
              </div>

              <TicketDivider />

              {/* Products List */}
              {filteredProducts.length === 0 ? (
                <EmptyState
                  title="No hay productos con ese filtro"
                  description="Prueba cambiando de pestaña o borrando el texto de búsqueda."
                  icon={<ReceiptText className="size-5" aria-hidden="true" />}
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setProductFilter("todos");
                        setSearchQuery("");
                      }}
                    >
                      Mostrar todos los productos
                    </Button>
                  }
                />
              ) : (
                <div className="divide-border divide-y divide-dashed">
                  {filteredProducts.map((product) => {
                    const allocation = summarizeProductAllocation(product);
                    const isExpanded = Boolean(expandedProductIds[product.id]);
                    const activeQty = activeParticipant
                      ? (product.consumptions[activeParticipant.id] ?? 0)
                      : 0;
                    const maxForActive = Math.max(
                      0,
                      Math.round((activeQty + allocation.pendingUnits) * 100) / 100,
                    );

                    const participantsWithUnits = room.participants.filter(
                      (p) => (product.consumptions[p.id] ?? 0) > 0,
                    );

                    return (
                      <div
                        key={product.id}
                        className={cn(
                          "space-y-3 py-4 first:pt-1 last:pb-1 transition-colors",
                          activeQty > 0 &&
                            "-mx-2 rounded-xl bg-primary-subtle/30 px-2 sm:-mx-3 sm:px-3",
                        )}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          {/* Product title & quantities metadata */}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-display text-foreground text-base font-bold">
                                {product.name}
                              </h3>
                              <StatusBadge
                                tone="neutral"
                                label={product.category}
                                withIcon={false}
                                mono
                              />
                            </div>

                            {product.note && (
                              <p className="text-muted-foreground text-xs">{product.note}</p>
                            )}

                            <div className="text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs">
                              <span className="tabular-amount">
                                {formatQuantity(product.quantity)}×{" "}
                                {formatCents(product.unitPriceCents)} ={" "}
                                <strong className="text-foreground">
                                  {formatCents(allocation.lineTotalCents)}
                                </strong>
                              </span>
                              <span>·</span>
                              <span className="tabular-amount">
                                Asig:{" "}
                                <strong className="text-foreground">
                                  {formatQuantity(allocation.assignedUnits)}
                                </strong>
                              </span>
                              <PendingUnitsBadge
                                pendingUnits={allocation.pendingUnits}
                                excessUnits={allocation.excessUnits}
                              />
                            </div>

                            {/* Compact tags of people who consumed this item */}
                            {participantsWithUnits.length > 0 && !isExpanded && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                {participantsWithUnits.map((p) => (
                                  <span
                                    key={p.id}
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-medium",
                                      PARTICIPANT_SOFT_BADGE_CLASS[p.color],
                                    )}
                                  >
                                    <span>{p.shortName.split(" ")[0]}</span>
                                    <span className="tabular-amount font-bold">
                                      ×{formatQuantity(product.consumptions[p.id] ?? 0)}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Active participant stepper + expand toggle */}
                          <div className="flex flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
                            {activeParticipant && (
                              <div className="flex flex-col items-start gap-1 sm:items-end">
                                <span className="text-muted-foreground font-mono text-[10px] font-semibold uppercase">
                                  Consumo · {activeParticipant.shortName.split(" ")[0]}
                                </span>
                                <QuantityStepper
                                  value={activeQty}
                                  maxAllowed={maxForActive}
                                  itemLabel={product.name}
                                  onChange={(nextVal) =>
                                    handleUpdateConsumption(
                                      activeTicket.id,
                                      product.id,
                                      activeParticipant.id,
                                      nextVal,
                                    )
                                  }
                                />
                              </div>
                            )}

                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => handleToggleProductExpand(product.id)}
                              aria-expanded={isExpanded}
                              className="text-muted-foreground hover:text-foreground gap-1 font-mono text-[11px]"
                            >
                              <span>{isExpanded ? "Ocultar reparto" : "Reparto por persona"}</span>
                              {isExpanded ? (
                                <ChevronUp className="size-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="size-3.5" aria-hidden="true" />
                              )}
                            </Button>
                          </div>
                        </div>

                        {/* Expanded per-participant allocation drawer */}
                        {isExpanded && (
                          <div className="animate-drawer-in border-border bg-background/85 space-y-3 rounded-xl border p-3 sm:p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-foreground font-mono text-xs font-semibold">
                                Reparto ({formatQuantity(allocation.assignedUnits)}/
                                {formatQuantity(allocation.totalUnits)} uds)
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  onClick={() =>
                                    handleSplitEqually(
                                      activeTicket.id,
                                      product.id,
                                      product.quantity,
                                    )
                                  }
                                  className="bg-card gap-1"
                                >
                                  <Divide className="size-3" aria-hidden="true" />
                                  <span>Repartir por igual</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => handleClearProduct(activeTicket.id, product.id)}
                                  className="text-muted-foreground gap-1"
                                >
                                  <Eraser className="size-3" aria-hidden="true" />
                                  <span>Limpiar</span>
                                </Button>
                              </div>
                            </div>

                            <div className="divide-border divide-y divide-dashed">
                              {room.participants.map((participant) => {
                                const qty = product.consumptions[participant.id] ?? 0;
                                const lineShareCents = Math.round(qty * product.unitPriceCents);
                                const participantMax = Math.max(
                                  0,
                                  Math.round((qty + allocation.pendingUnits) * 100) / 100,
                                );

                                return (
                                  <div
                                    key={participant.id}
                                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                                  >
                                    <div className="flex items-center gap-2.5">
                                      <ParticipantAvatar
                                        participant={participant}
                                        size="sm"
                                        showFinishedBadge
                                      />
                                      <div>
                                        <p className="text-foreground text-xs font-semibold">
                                          {participant.name}
                                        </p>
                                        <MoneyDisplay
                                          cents={lineShareCents}
                                          tone={qty > 0 ? "primary" : "muted"}
                                          className="text-[11px]"
                                        />
                                      </div>
                                    </div>

                                    <QuantityStepper
                                      value={qty}
                                      maxAllowed={participantMax}
                                      itemLabel={`${product.name} para ${participant.name}`}
                                      onChange={(nextVal) =>
                                        handleUpdateConsumption(
                                          activeTicket.id,
                                          product.id,
                                          participant.id,
                                          nextVal,
                                        )
                                      }
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Ticket adjustments footer */}
              <TicketDivider />
              <div className="space-y-1.5 text-xs">
                <ThermalLeader
                  label="Subtotal productos"
                  value={formatCents(activeTicketSummary.itemsSubtotalCents)}
                />
                {activeTicketSummary.taxCents > 0 && (
                  <ThermalLeader
                    label={activeTicket.taxLabel}
                    value={`+${formatCents(activeTicketSummary.taxCents)}`}
                  />
                )}
                {activeTicketSummary.discountCents > 0 && (
                  <ThermalLeader
                    label={activeTicket.discountLabel ?? "Descuentos"}
                    value={`-${formatCents(activeTicketSummary.discountCents)}`}
                  />
                )}
                {activeTicketSummary.tipCents > 0 && (
                  <ThermalLeader
                    label="Propina"
                    value={`+${formatCents(activeTicketSummary.tipCents)}`}
                  />
                )}
                <ThermalLeader
                  label="Total ticket"
                  value={formatCents(activeTicketSummary.ticketGrandTotalCents)}
                  highlight
                  className="pt-1"
                />
              </div>
            </TicketShell>
          ) : (
            <EmptyState
              title="No hay tickets en esta sala"
              description="Añade un ticket simulado para empezar a asignar productos entre los participantes."
              action={
                <Button type="button" onClick={() => setAddTicketOpen(true)}>
                  Añadir ticket simulado
                </Button>
              }
            />
          )}

          {/* Mobile contextual summary banner */}
          {activeParticipant && activeParticipantBalance && (
            <div className="bg-ink text-ink-foreground flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 lg:hidden">
              <div>
                <p className="text-ink-foreground/75 font-mono text-[10px] font-semibold uppercase">
                  Parte estimada · {activeParticipant.shortName}
                </p>
                <span className="tabular-amount font-mono text-xl font-bold">
                  {formatCents(activeParticipantBalance.totalCents)}
                </span>
              </div>
              <Button asChild size="sm" className="gap-1.5 font-semibold">
                <Link href={`/rooms/${room.id}/balance`}>
                  <Scale className="size-4" aria-hidden="true" />
                  <span>Ver balance</span>
                </Link>
              </Button>
            </div>
          )}
        </section>
      </div>

      {/* Add Simulated Ticket Dialog */}
      <Dialog open={addTicketOpen} onOpenChange={setAddTicketOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2 text-lg">
              <ReceiptText className="text-primary size-4" aria-hidden="true" />
              <span>Añadir ticket simulado</span>
            </DialogTitle>
            <DialogDescription>
              Crea una comanda de prueba en esta sesión para comprobar el selector y el balance.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSimulatedTicket} className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="tkt-title" className="text-sm font-medium">
                Título del ticket
              </label>
              <Input
                id="tkt-title"
                value={newTicketTitle}
                onChange={(event) => setNewTicketTitle(event.target.value)}
                placeholder="Ej. Cafetería desayuno"
                className="bg-background"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tkt-merchant" className="text-sm font-medium">
                Comercio <span className="text-muted-foreground font-normal">(opcional)</span>
              </label>
              <Input
                id="tkt-merchant"
                value={newTicketMerchant}
                onChange={(event) => setNewTicketMerchant(event.target.value)}
                placeholder="Ej. Federal Café"
                className="bg-background"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tkt-item" className="text-sm font-medium">
                Primer producto del ticket
              </label>
              <Input
                id="tkt-item"
                value={newTicketItemName}
                onChange={(event) => setNewTicketItemName(event.target.value)}
                placeholder="Ej. Café con leche"
                className="bg-background"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="tkt-qty" className="text-sm font-medium">
                  Cantidad
                </label>
                <Input
                  id="tkt-qty"
                  value={newTicketQty}
                  onChange={(event) => setNewTicketQty(event.target.value)}
                  inputMode="decimal"
                  className="bg-background font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="tkt-price" className="text-sm font-medium">
                  Precio unitario (€)
                </label>
                <Input
                  id="tkt-price"
                  value={newTicketPrice}
                  onChange={(event) => setNewTicketPrice(event.target.value)}
                  inputMode="decimal"
                  className="bg-background font-mono"
                />
              </div>
            </div>

            {ticketFormError && (
              <p role="alert" className="text-destructive text-xs font-medium">
                {ticketFormError}
              </p>
            )}

            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddTicketOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit">Añadir ticket</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
