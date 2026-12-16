import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function DataList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "border-border bg-card divide-border divide-y overflow-hidden rounded-xl border",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function DataListItem({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("p-4 transition-colors", className)}>{children}</div>;
}
