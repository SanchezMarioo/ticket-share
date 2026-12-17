import { formatCents } from "@/lib/formatters";

export function describeRoomEvent(
  eventType: string,
  payload: Record<string, unknown> | null,
): string {
  switch (eventType) {
    case "room_created":
      return "creó la sala";
    case "participant_joined":
      return "se unió a la sala";
    case "participant_left":
      return "salió de la sala";
    case "participant_removed":
      return "fue retirado de la sala";
    case "host_transferred":
      return "transfirió el rol de anfitrión";
    case "guest_merged":
      return "fusionó una participación previa de invitado";
    case "room_locked":
      return "bloqueó la sala para revisión";
    case "room_unlocked":
      return "reabrió la sala";
    case "room_finalized": {
      const grandTotal = payload?.grand_total_cents;
      const currency = payload?.currency;
      if (
        typeof grandTotal === "number" &&
        Number.isSafeInteger(grandTotal) &&
        typeof currency === "string"
      ) {
        return `finalizó la sala (${formatCents(grandTotal, currency)})`;
      }
      return "finalizó la sala y cerró el balance";
    }
    case "participant_confirmed": {
      const isManaged = payload?.managed === true;
      const targetName = typeof payload?.target_name === "string" ? payload.target_name : null;
      return isManaged && targetName
        ? `confirmó los consumos de ${targetName}`
        : "confirmó que ha terminado con sus consumos";
    }
    case "participant_unconfirmed": {
      const isManaged = payload?.managed === true;
      const targetName = typeof payload?.target_name === "string" ? payload.target_name : null;
      return isManaged && targetName
        ? `devolvió a pendiente la confirmación de ${targetName}`
        : "volvió a dejar sus consumos como pendientes";
    }
    case "participant_confirmation_invalidated": {
      const reason = typeof payload?.reason === "string" ? payload.reason : null;
      return reason === "ticket_item_updated"
        ? "editó un producto y reinició confirmaciones afectadas a pendiente"
        : "modificó consumos y su confirmación volvió a pendiente";
    }
    case "identity_conflict":
      return "registró un conflicto de identidad pendiente";
    case "identity_conflict_resolved":
      return "resolvió un conflicto de identidad";
    case "ticket_published": {
      const title = typeof payload?.title === "string" ? payload.title : null;
      return title ? `publicó el ticket "${title}"` : "publicó un nuevo ticket";
    }
    case "ticket_updated": {
      const title = typeof payload?.title === "string" ? payload.title : null;
      return title ? `actualizó el ticket "${title}"` : "actualizó un ticket";
    }
    case "ticket_status_changed": {
      const title = typeof payload?.title === "string" ? payload.title : null;
      const status = typeof payload?.status === "string" ? payload.status : null;
      return title && status
        ? `cambió el estado de "${title}" a ${status}`
        : "cambió el estado de un ticket";
    }
    case "ticket_deleted": {
      const title = typeof payload?.title === "string" ? payload.title : null;
      return title ? `eliminó el ticket "${title}"` : "eliminó un ticket";
    }
    case "concept_created": {
      const label = typeof payload?.label === "string" ? payload.label : null;
      return label ? `añadió el concepto adicional "${label}"` : "añadió un concepto adicional";
    }
    case "concept_updated": {
      const label = typeof payload?.label === "string" ? payload.label : null;
      return label
        ? `actualizó el concepto adicional "${label}"`
        : "actualizó un concepto adicional";
    }
    case "concept_deleted": {
      const label = typeof payload?.label === "string" ? payload.label : null;
      return label ? `eliminó el concepto adicional "${label}"` : "eliminó un concepto adicional";
    }
    default:
      return "actualizó la sala";
  }
}
