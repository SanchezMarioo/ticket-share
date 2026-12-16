"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatQuantity } from "@/features/rooms/services/room-preview";
import { cn } from "@/lib/utils";

interface QuantityStepperProps {
  value: number;
  maxAllowed: number;
  itemLabel: string;
  onChange: (nextValue: number) => void;
  allowHalf?: boolean;
  className?: string;
}

export function QuantityStepper({
  value,
  maxAllowed,
  itemLabel,
  onChange,
  allowHalf = true,
  className,
}: QuantityStepperProps) {
  const [pulseKey, setPulseKey] = useState(0);

  const canDecrement = value > 0;
  const canIncrementWhole = value + 1 <= maxAllowed + 0.001;
  const canIncrementHalf = value + 0.5 <= maxAllowed + 0.001;

  const commitChange = (nextVal: number) => {
    setPulseKey((prev) => prev + 1);
    onChange(nextVal);
  };

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      <div className="border-border-strong/80 bg-card inline-flex items-center rounded-lg border p-0.5 shadow-[var(--shadow-subtle)]">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="hover:bg-secondary size-8 rounded-md active:scale-95"
          disabled={!canDecrement}
          onClick={() => commitChange(Math.max(0, value - 1))}
          aria-label={`Restar 1 unidad de ${itemLabel}`}
        >
          <Minus className="size-3.5" />
        </Button>

        <span
          key={pulseKey}
          aria-live="polite"
          className={cn(
            "tabular-amount min-w-[2.75rem] px-1.5 text-center font-mono text-sm font-semibold",
            value > 0 ? "text-primary" : "text-muted-foreground",
            pulseKey > 0 && "animate-amount-pop",
          )}
        >
          ×{formatQuantity(value)}
        </span>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="hover:bg-primary-subtle hover:text-primary size-8 rounded-md active:scale-95"
          disabled={!canIncrementWhole}
          onClick={() => commitChange(value + 1)}
          aria-label={`Sumar 1 unidad de ${itemLabel}`}
        >
          <Plus className="size-3.5" />
        </Button>
      </div>

      {allowHalf && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-border-strong/80 bg-card hover:border-primary hover:bg-primary-subtle hover:text-primary tabular-amount h-9 border-dashed px-2.5 font-mono text-xs font-semibold active:scale-95"
          disabled={!canIncrementHalf}
          onClick={() => commitChange(value + 0.5)}
          aria-label={`Añadir media ración (0,5) de ${itemLabel}`}
        >
          +½
        </Button>
      )}
    </div>
  );
}
