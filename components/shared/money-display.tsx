import { formatCents } from "@/features/rooms/services/room-preview";
import { cn } from "@/lib/utils";

interface MoneyDisplayProps {
  cents: number;
  signed?: boolean;
  tone?: "default" | "muted" | "primary" | "ink" | "success" | "warning" | "destructive";
  mono?: boolean;
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<MoneyDisplayProps["tone"]>, string> = {
  default: "text-foreground",
  muted: "text-muted-foreground",
  primary: "text-primary",
  ink: "text-ink",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

export function MoneyDisplay({
  cents,
  signed = false,
  tone = "default",
  mono = true,
  className,
}: MoneyDisplayProps) {
  const absFormatted = formatCents(Math.abs(cents));
  const prefix = signed ? (cents > 0 ? "+" : cents < 0 ? "-" : "") : cents < 0 ? "-" : "";

  return (
    <span
      className={cn(
        "tabular-amount font-semibold",
        mono && "font-mono",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {prefix}
      {absFormatted}
    </span>
  );
}
