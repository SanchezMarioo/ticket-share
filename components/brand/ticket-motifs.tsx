import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Crisp serrated receipt edge rendered in SVG. Intended sparingly for ticket slips.
 */
export function TicketSerratedEdge({
  position = "bottom",
  className,
}: {
  position?: "top" | "bottom";
  className?: string;
}) {
  const pathD =
    position === "bottom"
      ? "M0 0 H400 V2 L390 10 L380 2 L370 10 L360 2 L350 10 L340 2 L330 10 L320 2 L310 10 L300 2 L290 10 L280 2 L270 10 L260 2 L250 10 L240 2 L230 10 L220 2 L210 10 L200 2 L190 10 L180 2 L170 10 L160 2 L150 10 L140 2 L130 10 L120 2 L110 10 L100 2 L90 10 L80 2 L70 10 L60 2 L50 10 L40 2 L30 10 L20 2 L10 10 L0 2 Z"
      : "M0 10 H400 V8 L390 0 L380 8 L370 0 L360 8 L350 0 L340 8 L330 0 L320 8 L310 0 L300 8 L290 0 L280 8 L270 0 L260 8 L250 0 L240 8 L230 0 L220 8 L210 0 L200 8 L190 0 L180 8 L170 0 L160 8 L150 0 L140 8 L130 0 L120 8 L110 0 L100 8 L90 0 L80 8 L70 0 L60 8 L50 0 L40 8 L30 0 L20 8 L10 0 L0 8 Z";

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 10"
      preserveAspectRatio="none"
      className={cn("text-card block h-2.5 w-full shrink-0", className)}
    >
      <path d={pathD} fill="currentColor" />
    </svg>
  );
}

/**
 * Ticket paper sheet container with subtle ink framing and optional serrated tear edge.
 */
export function TicketShell({
  children,
  perforatedTop = false,
  perforatedBottom = false,
  className,
  contentClassName,
}: {
  children: ReactNode;
  perforatedTop?: boolean;
  perforatedBottom?: boolean;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      {perforatedTop && <TicketSerratedEdge position="top" />}
      <div
        className={cn(
          "border-border bg-card shadow-[var(--shadow-paper)] border",
          perforatedTop ? "border-t-0" : "rounded-t-xl",
          perforatedBottom ? "border-b-0" : "rounded-b-xl",
          contentClassName,
        )}
      >
        {children}
      </div>
      {perforatedBottom && <TicketSerratedEdge position="bottom" />}
    </div>
  );
}

/**
 * Dashed thermal separator with side punch notches referencing real ticket slips.
 */
export function TicketDivider({
  notchBgClass = "bg-background",
  className,
}: {
  notchBgClass?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative my-3 flex items-center", className)} aria-hidden="true">
      <span
        className={cn(
          "border-border -ml-[17px] size-3.5 shrink-0 rounded-full border-r",
          notchBgClass,
        )}
      />
      <div className="border-border-strong flex-1 border-t border-dashed" />
      <span
        className={cn(
          "border-border -mr-[17px] size-3.5 shrink-0 rounded-full border-l",
          notchBgClass,
        )}
      />
    </div>
  );
}

/**
 * Editorial comanda rubber-stamp pill.
 */
export function ComandaStamp({
  label,
  tone = "ink",
  tilted = false,
  className,
}: {
  label: string;
  tone?: "ink" | "primary" | "success" | "warning";
  tilted?: boolean;
  className?: string;
}) {
  const toneClass =
    tone === "primary"
      ? "border-primary/60 text-primary bg-primary-subtle/50"
      : tone === "success"
        ? "border-success/60 text-success-foreground bg-success-surface/65"
        : tone === "warning"
          ? "border-warning/60 text-warning-foreground bg-warning-surface/75"
          : "border-ink/40 text-ink bg-ink-soft/60";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase select-none",
        toneClass,
        tilted && "-rotate-2",
        className,
      )}
    >
      {label}
    </span>
  );
}

/**
 * Receipt line with dotted leader connecting concept and tabular value.
 */
export function ThermalLeader({
  label,
  value,
  sublabel,
  highlight = false,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  sublabel?: string;
  highlight?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("space-y-0.5", className)}>
      <div className="flex items-baseline gap-2">
        <span
          className={cn(
            "shrink-0 text-xs sm:text-sm",
            highlight ? "text-foreground font-bold" : "text-foreground font-medium",
          )}
        >
          {label}
        </span>
        <span
          aria-hidden="true"
          className="border-border-strong/70 min-w-4 flex-1 border-b border-dotted"
        />
        <span
          className={cn(
            "tabular-amount shrink-0 font-mono text-xs sm:text-sm",
            highlight ? "text-primary font-bold" : "text-foreground font-semibold",
          )}
        >
          {value}
        </span>
      </div>
      {sublabel && <p className="text-muted-foreground text-[11px]">{sublabel}</p>}
    </div>
  );
}
