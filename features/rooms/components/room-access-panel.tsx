"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, Link2, Lock, Plus, ShieldCheck, TicketCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createRoomInvitationAction,
  revokeRoomInvitationAction,
} from "@/features/rooms/actions/room.actions";
import {
  isRoomMutableStatus,
  type CreatedRoomInvitation,
  type RoomDetailRecord,
  type RoomInvitationStatus,
  type RoomInvitationSummary,
} from "@/features/rooms/types/room-domain";

interface RoomAccessPanelProps {
  room: RoomDetailRecord;
  isHost: boolean;
  invitations: RoomInvitationSummary[];
}

const ACCESS_MODE_LABELS: Record<RoomDetailRecord["accessMode"], string> = {
  abierta: "Abierta (sin PIN obligatorio)",
  por_codigo: "Por código y PIN",
  solo_invitacion: "Solo mediante invitación",
};

const INVITATION_STATUS_UI: Record<
  RoomInvitationStatus,
  { label: string; tone: "success" | "error" | "warning" | "neutral" }
> = {
  active: { label: "Activa", tone: "success" },
  revoked: { label: "Revocada", tone: "error" },
  expired: { label: "Caducada", tone: "warning" },
  exhausted: { label: "Agotada", tone: "neutral" },
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("es-ES", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildAbsoluteJoinUrl(pathWithQuery: string): string {
  if (typeof window === "undefined") {
    return pathWithQuery;
  }
  return `${window.location.origin}${pathWithQuery}`;
}

export function RoomAccessPanel({ room, isHost, invitations }: RoomAccessPanelProps) {
  const router = useRouter();
  const isMutable = isRoomMutableStatus(room.status);

  const [maxUsesChoice, setMaxUsesChoice] = useState<string>("unlimited");
  const [expiresChoice, setExpiresChoice] = useState<string>("168");
  const [isCreating, setIsCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [createdInvitation, setCreatedInvitation] = useState<CreatedRoomInvitation | null>(null);

  const codeEntryUrl = buildAbsoluteJoinUrl(
    `/rooms/join?code=${encodeURIComponent(room.roomCode)}`,
  );
  const directRoomEntryUrl = buildAbsoluteJoinUrl(
    `/rooms/join?room=${encodeURIComponent(room.id)}`,
  );

  async function handleCopyText(value: string, successLabel: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(successLabel);
    } catch {
      toast.error("No pudimos copiar al portapapeles en este navegador.");
    }
  }

  async function handleCreateInvitation() {
    if (isCreating || !isMutable) {
      return;
    }

    const maxUses = maxUsesChoice === "unlimited" ? null : Number(maxUsesChoice);
    const expiresInHours = expiresChoice === "never" ? null : Number(expiresChoice);

    setIsCreating(true);
    try {
      const result = await createRoomInvitationAction({
        roomId: room.id,
        maxUses: Number.isFinite(maxUses) ? maxUses : null,
        expiresInHours: Number.isFinite(expiresInHours) ? expiresInHours : null,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setCreatedInvitation(result.data);
      toast.success("Enlace de invitación creado");
      router.refresh();
    } catch {
      toast.error("Error de red al crear la invitación.");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleRevokeInvitation(invitationId: string) {
    if (revokingId || !isMutable) {
      return;
    }

    setRevokingId(invitationId);
    try {
      const result = await revokeRoomInvitationAction({
        roomId: room.id,
        invitationId,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (createdInvitation?.invitation.id === invitationId) {
        setCreatedInvitation(null);
      }
      toast.success("Invitación revocada");
      router.refresh();
    } catch {
      toast.error("Error de red al revocar la invitación.");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Access summary */}
      <div className="border-border bg-secondary/35 space-y-3 rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="text-primary size-4" aria-hidden="true" />
            <span>Acceso a la sala</span>
          </div>
          <span className="text-muted-foreground font-mono text-xs">
            {ACCESS_MODE_LABELS[room.accessMode]}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="border-border bg-card rounded-lg border p-3">
            <div className="text-muted-foreground font-mono text-[11px] uppercase">
              Código de sala
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="font-mono text-base font-bold tracking-wider">{room.roomCode}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => void handleCopyText(room.roomCode, "Código copiado")}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>Copiar</span>
              </Button>
            </div>
            <p className="text-muted-foreground mt-1 text-[11px]">
              {room.accessMode === "solo_invitacion"
                ? "Sala privada: solo accesible mediante token de invitación."
                : room.isDiscoverable
                  ? "Descuento/entrada pública por código habilitada."
                  : "Código oculto para búsqueda pública; comparte el enlace directo."}
            </p>
          </div>

          <div className="border-border bg-card rounded-lg border p-3">
            <div className="text-muted-foreground font-mono text-[11px] uppercase">
              Política y compartición
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-medium">
              <ShieldCheck className="text-primary size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {room.registrationRequirement === "obligatorio"
                  ? "Exige cuenta registrada"
                  : "Registro opcional"}
              </span>
            </div>
            {room.accessMode === "por_codigo" && (
              <div className="text-muted-foreground mt-1 flex items-center gap-1.5 text-[11px]">
                <Lock className="size-3 shrink-0" aria-hidden="true" />
                <span>Protegida con PIN cifrado en servidor</span>
              </div>
            )}
            {room.accessMode !== "solo_invitacion" && (
              <div className="mt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() =>
                    void handleCopyText(
                      room.isDiscoverable ? codeEntryUrl : directRoomEntryUrl,
                      "Enlace de entrada copiado",
                    )
                  }
                >
                  <Link2 className="size-3.5" aria-hidden="true" />
                  <span>Copiar enlace directo</span>
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Host invitations */}
      {isHost && (
        <div className="border-border bg-card space-y-4 rounded-xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-foreground text-base font-bold">
                Enlaces de invitación privados
              </h3>
              <p className="text-muted-foreground text-xs">
                Los tokens se almacenan solo como hash SHA-256. Úsalos para invitar a miembros sin
                exponer la sala públicamente.
              </p>
            </div>
          </div>

          {createdInvitation && (
            <Alert className="border-primary/40 bg-primary-subtle/35">
              <TicketCheck className="text-primary size-4" aria-hidden="true" />
              <AlertTitle>Invitación generada (visible una sola vez)</AlertTitle>
              <AlertDescription className="space-y-2 pt-1">
                <p className="text-xs">
                  Guarda o comparte este enlace ahora. Cuando cierres este aviso no podremos volver
                  a mostrar el token original en texto plano.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="border-border bg-card rounded border px-2 py-1 font-mono text-[11px] break-all">
                    {buildAbsoluteJoinUrl(
                      `/rooms/join?token=${encodeURIComponent(createdInvitation.plaintextToken)}`,
                    )}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 gap-1 text-xs"
                    onClick={() =>
                      void handleCopyText(
                        buildAbsoluteJoinUrl(
                          `/rooms/join?token=${encodeURIComponent(createdInvitation.plaintextToken)}`,
                        ),
                        "Enlace de invitación copiado",
                      )
                    }
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                    <span>Copiar enlace</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => setCreatedInvitation(null)}
                  >
                    Ocultar
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          {isMutable ? (
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div className="space-y-1">
                <label className="text-muted-foreground block font-mono text-[11px] uppercase">
                  Límite de usos
                </label>
                <Select value={maxUsesChoice} onValueChange={setMaxUsesChoice}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unlimited">Usos ilimitados</SelectItem>
                    <SelectItem value="1">1 uso único</SelectItem>
                    <SelectItem value="5">Hasta 5 usos</SelectItem>
                    <SelectItem value="10">Hasta 10 usos</SelectItem>
                    <SelectItem value="25">Hasta 25 usos</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-muted-foreground block font-mono text-[11px] uppercase">
                  Caducidad
                </label>
                <Select value={expiresChoice} onValueChange={setExpiresChoice}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="24">24 horas</SelectItem>
                    <SelectItem value="72">3 días</SelectItem>
                    <SelectItem value="168">7 días</SelectItem>
                    <SelectItem value="720">30 días</SelectItem>
                    <SelectItem value="never">Sin caducidad</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Button
                type="button"
                disabled={isCreating}
                onClick={() => void handleCreateInvitation()}
                className="gap-1.5"
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>{isCreating ? "Generando..." : "Crear invitación"}</span>
              </Button>
            </div>
          ) : (
            <p className="text-muted-foreground text-xs">
              La sala está {room.status}; desbloquéala para emitir o revocar invitaciones.
            </p>
          )}

          {invitations.length === 0 ? (
            <p className="text-muted-foreground border-border rounded-lg border border-dashed p-3 text-xs">
              Todavía no has generado enlaces de invitación para esta sala.
            </p>
          ) : (
            <div className="border-border divide-border divide-y rounded-lg border">
              {invitations.map((invitation) => {
                const statusUi = INVITATION_STATUS_UI[invitation.status];
                return (
                  <div
                    key={invitation.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone={statusUi.tone} label={statusUi.label} mono />
                        <span className="font-mono text-[11px]">
                          Usos: {invitation.usesCount}
                          {invitation.maxUses !== null
                            ? ` / ${invitation.maxUses}`
                            : " (sin límite)"}
                        </span>
                      </div>
                      <div className="text-muted-foreground text-[11px]">
                        Creada el {formatDateTime(invitation.createdAt)}
                        {invitation.expiresAt
                          ? ` · Caduca el ${formatDateTime(invitation.expiresAt)}`
                          : " · Sin caducidad"}
                      </div>
                    </div>

                    {invitation.status === "active" && isMutable && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={revokingId === invitation.id}
                        onClick={() => void handleRevokeInvitation(invitation.id)}
                        className="text-destructive hover:text-destructive h-7 gap-1 px-2.5 text-xs"
                      >
                        <XCircle className="size-3.5" aria-hidden="true" />
                        <span>{revokingId === invitation.id ? "Revocando..." : "Revocar"}</span>
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
