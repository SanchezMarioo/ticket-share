"use client";

import Link from "next/link";
import { ArrowRight, Plus, RotateCcw, Search, SlidersHorizontal, User } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ComandaStamp, TicketDivider } from "@/components/brand/ticket-motifs";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { RoomStatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import {
  useDemoWorkspace,
  type UiSimulationMode,
} from "@/features/rooms/context/demo-workspace-context";
import { formatCents, summarizeRoom } from "@/features/rooms/services/room-preview";
import { cn } from "@/lib/utils";

export function RoomsBrowserDialog({
  open,
  onOpenChange,
  onOpenJoinByCode,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenJoinByCode: () => void;
}) {
  const { rooms } = useDemoWorkspace();
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
    );
  }, [rooms, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold">Salas y mesas</DialogTitle>
          <DialogDescription>
            Cambia rápidamente entre salas de demostración o únete mediante un código.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nombre o código..."
              className="pl-9"
            />
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {filtered.length === 0 ? (
              <div className="border-border rounded-lg border border-dashed p-6 text-center">
                <p className="text-foreground text-sm font-medium">Sin coincidencias</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Prueba otro término o únete con un código de invitación.
                </p>
              </div>
            ) : (
              filtered.map((room) => {
                const summary = summarizeRoom(room);
                return (
                  <Link
                    key={room.id}
                    href={`/rooms/${room.id}`}
                    onClick={() => onOpenChange(false)}
                    className="border-border hover:border-primary/50 hover:bg-secondary/50 flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-foreground truncate text-sm font-semibold">
                          {room.name}
                        </span>
                        <RoomStatusBadge status={room.status} />
                      </div>
                      <p className="text-muted-foreground flex items-center gap-2 text-xs">
                        <span className="font-mono">{room.code}</span>
                        <span>·</span>
                        <span>{room.participants.length} personas</span>
                        <span>·</span>
                        <span className="tabular-amount font-medium">
                          {formatCents(summary.roomGrandTotalCents)}
                        </span>
                      </p>
                    </div>
                    <ArrowRight className="text-muted-foreground size-4 shrink-0" />
                  </Link>
                );
              })
            )}
          </div>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              onOpenJoinByCode();
            }}
          >
            Unirse con código
          </Button>
          <Button asChild onClick={() => onOpenChange(false)}>
            <Link href="/rooms/new" className="gap-1.5">
              <Plus className="size-4" aria-hidden="true" />
              <span>Crear nueva sala</span>
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ProfileDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user, rooms } = useDemoWorkspace();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="font-display flex items-center gap-2 text-xl font-bold">
              <User className="text-primary size-4" aria-hidden="true" />
              <span>Pase de comensal</span>
            </DialogTitle>
            <ComandaStamp label="DEMO" tone="ink" />
          </div>
          <DialogDescription>
            Perfil simulado para probar cómo identifica TicketShare tus consumos en cada mesa.
          </DialogDescription>
        </DialogHeader>

        <div className="border-border bg-background space-y-3 rounded-xl border p-4">
          <div className="flex items-center gap-3.5">
            <ParticipantAvatar
              participant={{
                name: user.name,
                initials: user.initials,
                color: user.color,
                isFinished: false,
              }}
              size="lg"
            />
            <div className="min-w-0">
              <p className="font-display text-foreground truncate text-lg font-bold">{user.name}</p>
              <p className="text-muted-foreground truncate text-sm">{user.email}</p>
            </div>
          </div>
          <TicketDivider notchBgClass="bg-card" />
          <div className="text-muted-foreground flex items-center justify-between font-mono text-xs">
            <span>{user.handle}</span>
            <span>{rooms.length} salas activas en sesión</span>
          </div>
        </div>

        <Alert className="bg-secondary/50 border-border">
          <AlertTitle className="text-sm font-semibold">Autenticación pendiente</AlertTitle>
          <AlertDescription className="text-xs">
            Clerk se integrará en la siguiente fase técnica. Actualmente los datos de perfil son
            locales para validar la identidad visual.
          </AlertDescription>
        </Alert>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Entendido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SIMULATION_MODE_OPTIONS: Array<{
  mode: UiSimulationMode;
  label: string;
  description: string;
}> = [
  {
    mode: "normal",
    label: "Normal (con datos)",
    description: "Muestra todas las salas, tickets y productos simulados.",
  },
  {
    mode: "loading",
    label: "Estado de carga",
    description: "Previsualiza los skeletons de carga en Dashboard y Sala.",
  },
  {
    mode: "empty",
    label: "Estado vacío",
    description: "Muestra el estado sin salas o sin resultados para validar el copy y CTA.",
  },
  {
    mode: "error",
    label: "Estado de error",
    description: "Simula un fallo recuperable con acción de reintento.",
  },
];

export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { uiMode, setUiMode, resetDemoData } = useDemoWorkspace();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2 text-xl font-bold">
            <SlidersHorizontal className="text-primary size-4" aria-hidden="true" />
            <span>Configuración de prototipo</span>
          </DialogTitle>
          <DialogDescription>
            Cambia el estado visual de las pantallas o restaura los datos simulados de la sesión.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <p className="text-foreground text-xs font-semibold tracking-wide uppercase">
            Simulador de estados de interfaz
          </p>
          <div className="space-y-2">
            {SIMULATION_MODE_OPTIONS.map((option) => {
              const active = uiMode === option.mode;
              return (
                <button
                  key={option.mode}
                  type="button"
                  onClick={() => {
                    setUiMode(option.mode);
                    toast.info(`Estado visual cambiado a: ${option.label}`);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-start justify-between gap-3 rounded-xl border p-3 text-left transition-colors",
                    active
                      ? "border-primary bg-primary-subtle/60"
                      : "border-border bg-card hover:bg-secondary/50",
                  )}
                >
                  <div>
                    <p className="text-foreground text-sm font-semibold">{option.label}</p>
                    <p className="text-muted-foreground text-xs">{option.description}</p>
                  </div>
                  <span
                    className={cn(
                      "mt-1 size-3.5 shrink-0 rounded-full border",
                      active ? "border-primary bg-primary" : "border-border-strong bg-background",
                    )}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            onClick={() => {
              resetDemoData();
              toast.success("Datos simulados restablecidos");
              onOpenChange(false);
            }}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            <span>Restaurar demo</span>
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
