import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StepItem {
  id: string;
  title: string;
  shortTitle?: string;
}

interface StepIndicatorProps {
  steps: StepItem[];
  currentStepIndex: number;
  onStepSelect?: (index: number) => void;
  className?: string;
}

export function StepIndicator({
  steps,
  currentStepIndex,
  onStepSelect,
  className,
}: StepIndicatorProps) {
  return (
    <nav aria-label="Progreso de pasos" className={cn("w-full", className)}>
      <ol className="grid grid-cols-4 gap-2 sm:gap-3">
        {steps.map((step, index) => {
          const isCompleted = index < currentStepIndex;
          const isCurrent = index === currentStepIndex;
          const canClick = Boolean(onStepSelect) && index <= currentStepIndex;
          const stepNum = String(index + 1).padStart(2, "0");

          return (
            <li key={step.id} className="min-w-0">
              <button
                type="button"
                disabled={!canClick}
                onClick={() => canClick && onStepSelect?.(index)}
                className={cn(
                  "group flex w-full flex-col gap-1.5 rounded-lg p-1.5 text-left transition-colors outline-none",
                  canClick
                    ? "hover:bg-secondary/75 focus-visible:ring-ring cursor-pointer focus-visible:ring-2"
                    : "cursor-default",
                )}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "flex h-6 min-w-7 shrink-0 items-center justify-center rounded border px-1.5 font-mono text-[11px] font-semibold transition-colors",
                      isCompleted && "border-success bg-success text-white",
                      isCurrent && "border-primary bg-primary text-primary-foreground",
                      !isCompleted &&
                        !isCurrent &&
                        "border-border-strong bg-secondary text-muted-foreground",
                    )}
                  >
                    {isCompleted ? <Check className="size-3.5" aria-hidden="true" /> : stepNum}
                  </span>
                  <div
                    className={cn(
                      "flex-1 border-t border-dashed transition-colors",
                      isCompleted
                        ? "border-success"
                        : isCurrent
                          ? "border-primary"
                          : "border-border-strong",
                    )}
                  />
                </div>
                <span
                  className={cn(
                    "truncate text-xs font-medium",
                    isCurrent
                      ? "text-foreground font-semibold"
                      : isCompleted
                        ? "text-success-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  <span className="sm:hidden">{step.shortTitle ?? step.title}</span>
                  <span className="hidden sm:inline">{step.title}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
