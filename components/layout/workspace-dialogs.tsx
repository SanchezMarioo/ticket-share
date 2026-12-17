"use client";

import Link from "next/link";
import { ArrowRight, Plus, RefreshCw, Search, Settings, UserCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { RoomStatusBadge, StatusBadge } from "@/components/shared/status-badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspaceDashboard } from "@/features/dashboard/components/workspace-dashboard-provider";
import { useCurrentUserProfile } from "@/features/profile/components/current-user-profile-provider";
import { formatCents } from "@/lib/formatters";

export { ProfileDialog } from "@/features/profile/components/profile-dialog";

export function RoomsBrowserDialog({
  open,
  onOpenChange,
  onOpenJoinByCode,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenJoinByCode: () => void;
}) {
  const { dashboard, isLoading, error, refreshDashboard } = useWorkspaceDashboard();
  const [query, setQuery] = useState("");
  const [isRetrying, setIsRetrying] = useState(false);

  const rooms = useMemo(() => dashboard?.rooms ?? [], [dashboard?.rooms]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.roomCode.toLowerCase().includes(q) ||
        (r.description?.toLowerCase().includes(q) ?? false),
    );
  }, [rooms, query]);

  const handleRetry = async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    await refreshDashboard();
    setIsRetrying(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold">Tus salas</DialogTitle>
          <DialogDescription>
            Consulta tus salas activas o finalizadas registradas en TicketShare.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {rooms.length > 0 && (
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
          )}

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {isLoading && !dashboard ? (
              <div className="space-y-2" aria-busy="true">
                <Skeleton className="h-16 w-full rounded-xl" />
                <Skeleton className="h-16 w-full rounded-xl" />
              </div>
            ) : error && !dashboard ? (
              <div className="border-destructive-border bg-destructive-surface space-y-3 rounded-lg border p-5 text-center">
                <p className="text-foreground text-sm font-semibold">
                  No se pudieron cargar tus salas
                </p>
                <p className="text-muted-foreground text-xs">{error}</p>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleRetry}
                  disabled={isRetrying}
                  className="gap-1.5"
                >
                  <RefreshCw className={`size-3.5 ${isRetrying ? "animate-spin" : ""}`} />
                  <span>{isRetrying ? "Reintentando..." : "Reintentar"}</span>
                </Button>
              </div>
            ) : rooms.length === 0 ? (
              <div className="border-border rounded-lg border border-dashed p-6 text-center">
                <p className="text-foreground text-sm font-medium">
                  Todavía no participas en ninguna sala
                </p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Cuando se habilite la creación y el acceso por código en la siguiente fase, tus
                  salas reales aparecerán aquí.
                </p>
              </div>
            ) : filtered.length === 0 ? (
              <div className="border-border rounded-lg border border-dashed p-6 text-center">
                <p className="text-foreground text-sm font-medium">Sin coincidencias</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Prueba otro término o revisa el listado completo en el dashboard.
                </p>
              </div>
            ) : (
              filtered.map((room) => (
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
                      <StatusBadge
                        tone={room.isCurrentHost ? "info" : "neutral"}
                        label={room.isCurrentHost ? "Anfitrión" : "Participante"}
                        withIcon={false}
                      />
                    </div>
                    <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono">{room.roomCode}</span>
                      <span>·</span>
                      <span>
                        {room.activeParticipantsCount}{" "}
                        {room.activeParticipantsCount === 1 ? "persona" : "personas"}
                      </span>
                      {room.status === "finalizada" && room.finalSnapshot && (
                        <>
                          <span>·</span>
                          <span className="tabular-amount font-medium">
                            {formatCents(
                              room.finalSnapshot.myTotalDueCents ??
                                room.finalSnapshot.roomGrandTotalCents,
                              room.currency,
                            )}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  <ArrowRight className="text-muted-foreground size-4 shrink-0" />
                </Link>
              ))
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
              <span>Crear sala</span>
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SettingsDialog({
  open,
  onOpenChange,
  onOpenProfile,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenProfile?: () => void;
}) {
  const { profile, isLoading } = useCurrentUserProfile();
  const prefs = profile?.preferences;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2 text-xl font-bold">
            <Settings className="text-primary size-4" aria-hidden="true" />
            <span>Configuración de la cuenta</span>
          </DialogTitle>
          <DialogDescription>
            Consulta los ajustes regionales y avisos activos guardados en Supabase.
          </DialogDescription>
        </DialogHeader>

        {isLoading && !profile ? (
          <div className="space-y-2.5" aria-busy="true">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ) : (
          <div className="border-border bg-secondary/40 divide-border divide-y rounded-xl border">
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">Divisa sugerida</span>
              <span className="text-foreground font-mono font-semibold">
                {prefs?.defaultCurrency ?? "EUR"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">Idioma de interfaz</span>
              <span className="text-foreground font-mono font-semibold">
                {prefs?.locale ?? "es-ES"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">Avisos de actividad en sala</span>
              <span className="text-foreground font-medium">
                {prefs?.notifyRoomActivity ? "Activos" : "Silenciados"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">Avisos de retención</span>
              <span className="text-foreground font-medium">
                {prefs?.notifyRetentionWarnings ? "Activos" : "Silenciados"}
              </span>
            </div>
          </div>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          {onOpenProfile ? (
            <Button type="button" variant="outline" className="gap-1.5" onClick={onOpenProfile}>
              <UserCheck className="size-4" aria-hidden="true" />
              <span>Editar en perfil</span>
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
