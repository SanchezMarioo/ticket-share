"use client";

import { useState } from "react";
import { FileText, ImageIcon, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { refreshTicketPhotoUrlAction } from "@/features/tickets/actions/ticket.actions";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

interface TicketPhotoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  ticket: TicketDetailSummary;
}

export function TicketPhotoDialog({ open, onOpenChange, roomId, ticket }: TicketPhotoDialogProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(ticket.photoUrl);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const activeUrl = signedUrl ?? ticket.photoUrl;
  const isPdf = ticket.photoMimeType === "application/pdf";

  async function handleRefreshUrl() {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const result = await refreshTicketPhotoUrlAction(roomId, ticket.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSignedUrl(result.data.signedUrl);
      toast.success("Enlace temporal actualizado");
    } catch {
      toast.error("No se pudo renovar el enlace de la fotografía.");
    } finally {
      setIsRefreshing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isPdf ? (
              <FileText className="text-primary size-4" aria-hidden="true" />
            ) : (
              <ImageIcon className="text-primary size-4" aria-hidden="true" />
            )}
            <span>Archivo privado · {ticket.title}</span>
          </DialogTitle>
          <DialogDescription>
            Acceso mediante URL firmada temporal de duración limitada sobre el bucket privado.
          </DialogDescription>
        </DialogHeader>

        {!activeUrl ? (
          <Alert>
            <AlertTitle>Archivo no disponible</AlertTitle>
            <AlertDescription className="text-xs">
              Este ticket no tiene archivo disponible o su enlace temporal ha caducado.
            </AlertDescription>
          </Alert>
        ) : isPdf ? (
          <div className="space-y-3">
            <iframe
              src={activeUrl}
              title={`PDF de ${ticket.title}`}
              className="border-border h-[60vh] w-full rounded-lg border bg-white"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button asChild size="sm" variant="outline">
                <a href={activeUrl} target="_blank" rel="noopener noreferrer">
                  Abrir PDF en pestaña nueva
                </a>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleRefreshUrl}
                disabled={isRefreshing}
                className="gap-1.5"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Renovar enlace</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="border-border bg-secondary/30 overflow-hidden rounded-xl border p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeUrl}
                alt={`Ticket ${ticket.title}`}
                className="mx-auto max-h-[65vh] w-auto rounded-lg object-contain"
              />
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleRefreshUrl}
                disabled={isRefreshing}
                className="gap-1.5"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Renovar enlace</span>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
