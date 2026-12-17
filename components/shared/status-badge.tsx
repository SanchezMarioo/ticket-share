import { AlertTriangle, CheckCircle2, CircleDot, Clock3, Info, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatQuantity } from "@/lib/formatters";
import type { RoomStatus } from "@/features/rooms/types/room-domain";
import { cn } from "@/lib/utils";

export type SemanticTone = "success" | "warning" | "error" | "info" | "neutral";

const TONE_STYLES: Record<SemanticTone, string> = {
  success: "border-success-border bg-success-surface text-success-foreground",
  warning: "border-warning-border bg-warning-surface text-warning-foreground",
  error: "border-destructive-border bg-destructive-surface text-destructive",
  info: "border-info-border bg-info-surface text-info-foreground",
  neutral: "border-border bg-secondary text-secondary-foreground",
};

interface StatusBadgeProps {
  tone: SemanticTone;
  label: string;
  withIcon?: boolean;
  mono?: boolean;
  className?: string;
}

export function StatusBadge({
  tone,
  label,
  withIcon = true,
  mono = false,
  className,
}: StatusBadgeProps) {
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "warning"
        ? Clock3
        : tone === "error"
          ? XCircle
          : tone === "info"
            ? CircleDot
            : Info;

  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1 rounded-md px-2 py-0.5 font-medium",
        mono && "font-mono text-[11px] tracking-wide uppercase",
        TONE_STYLES[tone],
        className,
      )}
    >
      {withIcon && <Icon className="size-3 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </Badge>
  );
}

const ROOM_STATUS_CONFIG: Record<RoomStatus, { label: string; tone: SemanticTone }> = {
  abierta: { label: "Abierta", tone: "info" },
  pendiente_revision: { label: "Pendiente", tone: "warning" },
  bloqueada: { label: "Bloqueada", tone: "neutral" },
  finalizada: { label: "Finalizada", tone: "success" },
};

export function RoomStatusBadge({ status, className }: { status: RoomStatus; className?: string }) {
  const config = ROOM_STATUS_CONFIG[status];
  return <StatusBadge tone={config.tone} label={config.label} mono className={className} />;
}

export function PendingUnitsBadge({
  pendingUnits,
  excessUnits = 0,
  className,
}: {
  pendingUnits: number;
  excessUnits?: number;
  className?: string;
}) {
  if (excessUnits > 0) {
    return (
      <Badge
        variant="outline"
        className={cn(
          "border-destructive-border bg-destructive-surface text-destructive gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold",
          className,
        )}
      >
        <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
        <span>Exceso +{formatQuantity(excessUnits)}</span>
      </Badge>
    );
  }

  if (pendingUnits > 0) {
    return (
      <StatusBadge
        tone="warning"
        label={`Faltan ${formatQuantity(pendingUnits)}`}
        mono
        className={className}
      />
    );
  }

  return <StatusBadge tone="success" label="Asignado" mono className={className} />;
}
