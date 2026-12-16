import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { TableShareSpotIllustration } from "@/components/brand/editorial-illustrations";
import { cn } from "@/lib/utils";

interface StateBoxProps {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function EmptyState({ title, description, action, icon, className }: StateBoxProps) {
  return (
    <div
      className={cn(
        "border-border-strong bg-card flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <div className="bg-secondary text-ink mb-3 flex size-12 items-center justify-center rounded-full">
          {icon}
        </div>
      ) : (
        <TableShareSpotIllustration className="mb-3 w-32" />
      )}
      <h3 className="font-display text-foreground text-lg font-bold tracking-tight">{title}</h3>
      <p className="text-muted-foreground mt-1 max-w-md text-sm">{description}</p>
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2.5">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, description, action, icon, className }: StateBoxProps) {
  return (
    <div
      role="alert"
      className={cn(
        "border-destructive-border bg-destructive-surface flex flex-col items-center justify-center rounded-xl border px-6 py-10 text-center",
        className,
      )}
    >
      <div className="bg-card text-destructive border-destructive-border mb-3 flex size-11 items-center justify-center rounded-full border">
        {icon ?? <AlertTriangle className="size-5" aria-hidden="true" />}
      </div>
      <h3 className="font-display text-foreground text-lg font-bold tracking-tight">{title}</h3>
      <p className="text-muted-foreground mt-1 max-w-md text-sm">{description}</p>
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2.5">{action}</div>}
    </div>
  );
}
