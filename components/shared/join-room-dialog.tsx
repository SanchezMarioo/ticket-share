"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { useDemoWorkspace } from "@/features/rooms/context/demo-workspace-context";

interface JoinRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function JoinRoomDialog({ open, onOpenChange }: JoinRoomDialogProps) {
  const router = useRouter();
  const { rooms, findRoomByCode } = useDemoWorkspace();
  const [code, setCode] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setErrorMessage(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setErrorMessage("Introduce un código de sala, por ejemplo TS-4829.");
      return;
    }

    const found = findRoomByCode(trimmed);
    if (!found) {
      setErrorMessage(
        "No encontramos ninguna sala simulada con ese código. Prueba con uno de los códigos de ejemplo.",
      );
      return;
    }

    setErrorMessage(null);
    onOpenChange(false);
    setCode("");
    toast.success(`Has entrado en "${found.name}"`);
    router.push(`/rooms/${found.id}`);
  };

  const handleSelectQuickCode = (sampleCode: string) => {
    setCode(sampleCode);
    setErrorMessage(null);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2 text-xl font-bold">
            <span className="bg-primary-subtle text-primary flex size-8 items-center justify-center rounded-lg">
              <KeyRound className="size-4" aria-hidden="true" />
            </span>
            <span>Unirse a una mesa</span>
          </DialogTitle>
          <DialogDescription>
            Introduce el código compartido por quien abrió la sala para entrar y marcar tus
            consumos.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="join-room-code" className="text-foreground text-sm font-medium">
              Código de la sala
            </label>
            <Input
              id="join-room-code"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.toUpperCase());
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Ej. TS-4829"
              className="h-11 font-mono tracking-wider uppercase"
              autoComplete="off"
            />
          </div>

          {errorMessage && (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}

          <div className="bg-secondary/70 space-y-2 rounded-lg p-3">
            <p className="text-muted-foreground text-xs font-medium">
              Códigos simulados disponibles para probar:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {rooms.slice(0, 3).map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => handleSelectQuickCode(room.code)}
                  className="border-border bg-card hover:border-primary hover:text-primary focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <span className="font-mono font-semibold">{room.code}</span>
                  <span className="text-muted-foreground max-w-[9rem] truncate">{room.name}</span>
                </button>
              ))}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" className="gap-1.5">
              <span>Entrar a la sala</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
