"use client";

import { KeyRound } from "lucide-react";
import { ComandaStamp } from "@/components/brand/ticket-motifs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { JoinRoomForm } from "@/features/rooms/components/join-room-form";

interface JoinRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function JoinRoomDialog({ open, onOpenChange }: JoinRoomDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <span className="bg-primary-subtle text-primary flex size-8 items-center justify-center rounded-lg">
              <KeyRound className="size-4" aria-hidden="true" />
            </span>
            <ComandaStamp label="Acceso a sala" tone="primary" />
          </div>
          <DialogTitle className="font-display text-xl font-bold">
            Unirse mediante código o invitación
          </DialogTitle>
          <DialogDescription>
            Introduce un código de sala o pega un enlace de invitación. Comprobaremos si exige
            cuenta o permite participar como invitado.
          </DialogDescription>
        </DialogHeader>

        <JoinRoomForm onJoined={() => onOpenChange(false)} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
