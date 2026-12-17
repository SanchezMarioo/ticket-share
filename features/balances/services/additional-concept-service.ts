import { ZodError } from "zod";
import {
  deleteAdditionalConceptInputSchema,
  upsertAdditionalConceptInputSchema,
  type UpsertAdditionalConceptInput,
} from "@/features/balances/schemas/concept-management.schema";
import { RoomRepositoryError } from "@/features/rooms/repositories/room-repository";
import type { ActionResult } from "@/types/common";

export interface AdditionalConceptServiceContext {
  internalUserId: string;
}

export interface AdditionalConceptServiceRepo {
  upsertAdditionalConcept: (input: UpsertAdditionalConceptInput) => Promise<string>;
  deleteAdditionalConcept: (conceptId: string) => Promise<void>;
}

export interface AdditionalConceptServiceDeps {
  getContext: () => Promise<AdditionalConceptServiceContext | null>;
  repo: AdditionalConceptServiceRepo;
}

function formatZodIssue(error: ZodError): string {
  return error.issues[0]?.message ?? "Los datos del concepto adicional no son válidos.";
}

export function mapAdditionalConceptSqlError(error: unknown, fallbackMessage: string): string {
  const message = error instanceof RoomRepositoryError ? error.message.toLowerCase() : "";

  if (message.includes("only room host")) {
    return "Solo el anfitrión de la sala puede crear, editar o eliminar conceptos adicionales.";
  }
  if (message.includes("immutable")) {
    return "La sala está bloqueada o finalizada y no admite cambios en conceptos adicionales.";
  }
  if (message.includes("cannot be edited in status") || message.includes("locked")) {
    return "El ticket asociado está bloqueado o procesándose por OCR y no admite cambios.";
  }
  if (message.includes("percentage tax concept")) {
    return "No se puede añadir un impuesto porcentual adicional si los precios del ticket ya incluyen IVA.";
  }
  if (message.includes("manual distribution")) {
    return "El reparto manual requiere importe fijo y asignaciones válidas que sumen el total.";
  }
  if (message.includes("manual allocations sum")) {
    return "La suma de importes asignados manualmente debe coincidir exactamente con el importe del concepto.";
  }
  if (message.includes("manual allocation amount")) {
    return "Ninguna asignación individual puede ser negativa ni superar el importe total del concepto.";
  }
  if (message.includes("not active and eligible")) {
    return "Solo puedes asignar importes manuales a participantes activos y elegibles en ese ámbito.";
  }
  if (message.includes("duplicate participant")) {
    return "No puedes repetir al mismo participante en las asignaciones manuales.";
  }
  if (message.includes("not found")) {
    return "No se encontró el concepto adicional o el ticket indicado.";
  }

  return fallbackMessage;
}

export async function upsertAdditionalConceptService(
  rawInput: unknown,
  deps: AdditionalConceptServiceDeps,
): Promise<ActionResult<{ conceptId: string }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para gestionar conceptos adicionales." };
  }

  const parsed = upsertAdditionalConceptInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  const normalized: UpsertAdditionalConceptInput =
    parsed.data.inputMode === "percentage"
      ? {
          ...parsed.data,
          amountCents: null,
          manualAllocations: [],
        }
      : {
          ...parsed.data,
          percentageValue: null,
          manualAllocations:
            parsed.data.distributionMethod === "manual" ? parsed.data.manualAllocations : [],
        };

  try {
    const conceptId = await deps.repo.upsertAdditionalConcept(normalized);
    return { ok: true, data: { conceptId } };
  } catch (error) {
    return {
      ok: false,
      error: mapAdditionalConceptSqlError(error, "No se pudo guardar el concepto adicional."),
    };
  }
}

export async function deleteAdditionalConceptService(
  rawInput: unknown,
  deps: AdditionalConceptServiceDeps,
): Promise<ActionResult<{ deleted: true }>> {
  const ctx = await deps.getContext();
  if (!ctx) {
    return { ok: false, error: "Debes iniciar sesión para eliminar conceptos adicionales." };
  }

  const parsed = deleteAdditionalConceptInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: formatZodIssue(parsed.error) };
  }

  try {
    await deps.repo.deleteAdditionalConcept(parsed.data.conceptId);
    return { ok: true, data: { deleted: true } };
  } catch (error) {
    return {
      ok: false,
      error: mapAdditionalConceptSqlError(error, "No se pudo eliminar el concepto adicional."),
    };
  }
}
