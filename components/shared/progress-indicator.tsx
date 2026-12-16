import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

interface ProgressIndicatorProps {
  value: number;
  label?: string;
  summaryText?: string;
  tone?: "primary" | "success" | "warning";
  className?: string;
}

export function ProgressIndicator({
  value,
  label,
  summaryText,
  tone = "primary",
  className,
}: ProgressIndicatorProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const indicatorClass =
    tone === "success"
      ? "[&>[data-slot=progress-indicator]]:bg-success"
      : tone === "warning"
        ? "[&>[data-slot=progress-indicator]]:bg-warning"
        : "[&>[data-slot=progress-indicator]]:bg-primary";

  return (
    <div className={cn("space-y-1.5", className)}>
      {(label || summaryText) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground font-medium">{label}</span>
          <span className="tabular-amount text-foreground font-semibold">
            {summaryText ?? `${clamped}%`}
          </span>
        </div>
      )}
      <Progress value={clamped} className={cn("bg-secondary h-2", indicatorClass)} />
    </div>
  );
}
