import type {
  CentAllocationResult,
  CentShareAllocation,
} from "@/features/balances/types/financial";
import type { Cents } from "@/features/products/types/product";

export interface WeightedAllocationEntry {
  id: string;
  weight: bigint;
}

function assertSafeIntegerCents(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} debe ser un entero seguro en céntimos (recibido: ${value}).`);
  }
}

/**
 * Distributes an integer cent amount using the exact rational Hamilton (largest-remainder) method
 * over BigInt weights, avoiding floating-point arithmetic completely.
 *
 * Tie-break ordering is strictly deterministic:
 * 1. Exact rational remainder descending (`(absTotal * weight) % totalWeight`)
 * 2. Weight descending
 * 3. Participant/entry ID ascending (locale-independent)
 */
export function allocateCentsByWeights(
  totalCents: Cents,
  entries: readonly WeightedAllocationEntry[],
): CentAllocationResult {
  assertSafeIntegerCents(totalCents, "totalCents");

  const sharesById: Record<string, CentShareAllocation> = {};
  const ZERO = BigInt(0);
  const normalizedEntries: WeightedAllocationEntry[] = [];
  const seenIds = new Set<string>();

  for (const entry of entries) {
    if (seenIds.has(entry.id)) {
      throw new Error(`Identificador duplicado en reparto ponderado: "${entry.id}".`);
    }
    if (entry.weight < ZERO) {
      throw new RangeError(`El peso para "${entry.id}" no puede ser negativo.`);
    }
    seenIds.add(entry.id);
    normalizedEntries.push(entry);
    sharesById[entry.id] = {
      id: entry.id,
      baseCents: 0,
      centAdjustmentCents: 0,
      allocatedCents: 0,
    };
  }

  if (totalCents === 0 || normalizedEntries.length === 0) {
    return {
      totalRequestedCents: totalCents,
      totalAllocatedCents: 0,
      unallocatedCents: totalCents,
      sharesById,
    };
  }

  let totalWeight = ZERO;
  for (const entry of normalizedEntries) {
    totalWeight += entry.weight;
  }

  if (totalWeight === ZERO) {
    return {
      totalRequestedCents: totalCents,
      totalAllocatedCents: 0,
      unallocatedCents: totalCents,
      sharesById,
    };
  }

  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = BigInt(Math.abs(totalCents));

  interface CandidateShare {
    id: string;
    weight: bigint;
    baseCentsAbs: bigint;
    remainderNumerator: bigint;
  }

  const candidates: CandidateShare[] = [];
  let sumBaseAbs = ZERO;

  for (const entry of normalizedEntries) {
    const numerator = absTotal * entry.weight;
    const baseAbs = numerator / totalWeight;
    const remainderNumerator = numerator % totalWeight;
    sumBaseAbs += baseAbs;

    const share = sharesById[entry.id];
    if (share) {
      const signedBase = Number(baseAbs) * sign;
      share.baseCents = signedBase === 0 ? 0 : signedBase;
      share.allocatedCents = share.baseCents;
    }

    if (entry.weight > ZERO) {
      candidates.push({
        id: entry.id,
        weight: entry.weight,
        baseCentsAbs: baseAbs,
        remainderNumerator,
      });
    }
  }

  const leftoverCents = Number(absTotal - sumBaseAbs);

  candidates.sort((a, b) => {
    if (b.remainderNumerator !== a.remainderNumerator) {
      return b.remainderNumerator > a.remainderNumerator ? 1 : -1;
    }
    if (b.weight !== a.weight) {
      return b.weight > a.weight ? 1 : -1;
    }
    if (a.id !== b.id) {
      return a.id < b.id ? -1 : 1;
    }
    return 0;
  });

  for (let i = 0; i < leftoverCents && i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (!candidate) continue;
    const entry = sharesById[candidate.id];
    if (entry) {
      entry.centAdjustmentCents += sign;
      entry.allocatedCents += sign;
    }
  }

  let totalAllocatedCents = 0;
  for (const share of Object.values(sharesById)) {
    totalAllocatedCents += share.allocatedCents;
  }

  return {
    totalRequestedCents: totalCents,
    totalAllocatedCents,
    unallocatedCents: totalCents - totalAllocatedCents,
    sharesById,
  };
}

/**
 * Distributes integer cents equally across the given unique IDs using deterministic Hamilton rounding.
 */
export function allocateCentsEqually(
  totalCents: Cents,
  recipientIds: readonly string[],
): CentAllocationResult {
  const unitWeight = BigInt(1);
  const weighted = recipientIds.map((id) => ({ id, weight: unitWeight }));
  return allocateCentsByWeights(totalCents, weighted);
}
