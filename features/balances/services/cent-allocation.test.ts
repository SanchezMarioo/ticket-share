import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allocateCentsByWeights,
  allocateCentsEqually,
  type WeightedAllocationEntry,
} from "@/features/balances/services/cent-allocation";

function permute<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += 1) {
    const current = items[i];
    if (current === undefined) continue;
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const sub of permute(rest)) {
      result.push([current, ...sub]);
    }
  }
  return result;
}

describe("Reparto monetario y método Hamilton (Grupos 3 y 4)", () => {
  it("reparte importes pequeños generando restos exactos (1, 2 y 7 céntimos)", () => {
    const oneCent = allocateCentsEqually(1, ["p1", "p2", "p3"]);
    assert.equal(oneCent.totalAllocatedCents, 1);
    assert.equal(oneCent.unallocatedCents, 0);
    assert.equal(oneCent.sharesById.p1?.allocatedCents, 1);
    assert.equal(oneCent.sharesById.p2?.allocatedCents, 0);
    assert.equal(oneCent.sharesById.p3?.allocatedCents, 0);

    const twoCents = allocateCentsEqually(2, ["p1", "p2", "p3"]);
    assert.equal(twoCents.totalAllocatedCents, 2);
    assert.equal(twoCents.sharesById.p1?.allocatedCents, 1);
    assert.equal(twoCents.sharesById.p2?.allocatedCents, 1);
    assert.equal(twoCents.sharesById.p3?.allocatedCents, 0);

    // 7 cents split proportionally across weights 3, 2, 2 (sum=7 -> exact: 3, 2, 2)
    // 10 cents across weights 3, 2, 2 (sum=7 -> 30/7=4 r2, 20/7=2 r6, 20/7=2 r6 -> +1 to p2 & p3)
    const tenCents = allocateCentsByWeights(10, [
      { id: "p1", weight: BigInt(3) },
      { id: "p2", weight: BigInt(2) },
      { id: "p3", weight: BigInt(2) },
    ]);
    assert.equal(tenCents.totalAllocatedCents, 10);
    assert.equal(tenCents.sharesById.p1?.allocatedCents, 4);
    assert.equal(tenCents.sharesById.p2?.allocatedCents, 3);
    assert.equal(tenCents.sharesById.p3?.allocatedCents, 3);
  });

  it("reparte importes negativos con suma exacta y ajuste de céntimos con signo", () => {
    const res = allocateCentsEqually(-100, ["p-b", "p-a", "p-c"]);
    assert.equal(res.totalRequestedCents, -100);
    assert.equal(res.totalAllocatedCents, -100);
    assert.equal(res.unallocatedCents, 0);
    assert.equal(res.sharesById["p-a"]?.allocatedCents, -34);
    assert.equal(res.sharesById["p-a"]?.centAdjustmentCents, -1);
    assert.equal(res.sharesById["p-b"]?.allocatedCents, -33);
    assert.equal(res.sharesById["p-c"]?.allocatedCents, -33);

    const tinyNeg = allocateCentsEqually(-1, ["z", "a"]);
    assert.equal(tinyNeg.totalAllocatedCents, -1);
    assert.equal(tinyNeg.sharesById.a?.allocatedCents, -1);
    assert.equal(tinyNeg.sharesById.z?.allocatedCents, 0);
  });

  it("desempata restos iguales primero por mayor peso y luego por identificador ascendente", () => {
    // Weights 1 and 3 (total=4) on 2 cents:
    // 2*1/4 = 0 rem 2; 2*3/4 = 1 rem 2 -> exact remainder tie (rem=2), higher weight (3) wins!
    const tieByWeight = allocateCentsByWeights(2, [
      { id: "a-light", weight: BigInt(1) },
      { id: "z-heavy", weight: BigInt(3) },
    ]);
    assert.equal(tieByWeight.sharesById["z-heavy"]?.allocatedCents, 2);
    assert.equal(tieByWeight.sharesById["z-heavy"]?.centAdjustmentCents, 1);
    assert.equal(tieByWeight.sharesById["a-light"]?.allocatedCents, 0);

    // Zero-weight entries never receive rounding remainders
    const withZeroWeight = allocateCentsByWeights(1, [
      { id: "a-zero", weight: BigInt(0) },
      { id: "b-active", weight: BigInt(2) },
      { id: "c-active", weight: BigInt(2) },
    ]);
    assert.equal(withZeroWeight.sharesById["a-zero"]?.allocatedCents, 0);
    assert.equal(withZeroWeight.sharesById["b-active"]?.allocatedCents, 1);
    assert.equal(withZeroWeight.sharesById["c-active"]?.allocatedCents, 0);
  });

  it("mantiene invariancia exacta de suma y total independencia frente al orden de entrada", () => {
    const entries: WeightedAllocationEntry[] = [
      { id: "part-3", weight: BigInt(1750) },
      { id: "part-1", weight: BigInt(1250) },
      { id: "part-2", weight: BigInt(1750) },
      { id: "part-0", weight: BigInt(0) },
    ];

    const baseline = allocateCentsByWeights(1999, entries);
    assert.equal(baseline.totalAllocatedCents, 1999);
    assert.equal(baseline.unallocatedCents, 0);

    for (const permuted of permute(entries)) {
      const candidate = allocateCentsByWeights(1999, permuted);
      assert.equal(candidate.totalAllocatedCents, 1999);
      for (const item of entries) {
        assert.deepEqual(candidate.sharesById[item.id], baseline.sharesById[item.id]);
      }
    }
  });

  it("conserva el importe exacto en batería amplia de importes primos y pesos irregulares", () => {
    const totals = [0, 1, 2, 3, 7, 13, 97, 100, 101, 999, 1000, 4999, 1234567, -37, -1001];
    const weightSets = [
      [BigInt(1), BigInt(1), BigInt(1)],
      [BigInt(3), BigInt(5), BigInt(7)],
      [BigInt(25), BigInt(50), BigInt(125), BigInt(150)],
      [BigInt(0), BigInt(11), BigInt(13), BigInt(17)],
    ];

    for (const total of totals) {
      for (const weights of weightSets) {
        const res = allocateCentsByWeights(
          total,
          weights.map((weight, idx) => ({ id: `id-${idx}`, weight })),
        );
        assert.equal(res.totalAllocatedCents, total);
        assert.equal(res.unallocatedCents, 0);
      }
    }
  });

  it("gestiona listas vacías, pesos totales en cero y errores de entrada inválidos", () => {
    const empty = allocateCentsByWeights(500, []);
    assert.equal(empty.totalAllocatedCents, 0);
    assert.equal(empty.unallocatedCents, 500);

    const zeroWeights = allocateCentsByWeights(500, [
      { id: "a", weight: BigInt(0) },
      { id: "b", weight: BigInt(0) },
    ]);
    assert.equal(zeroWeights.totalAllocatedCents, 0);
    assert.equal(zeroWeights.unallocatedCents, 500);

    assert.throws(() => allocateCentsByWeights(12.5, [{ id: "a", weight: BigInt(1) }]), RangeError);
    assert.throws(
      () =>
        allocateCentsByWeights(100, [
          { id: "a", weight: BigInt(1) },
          { id: "a", weight: BigInt(2) },
        ]),
      Error,
    );
    assert.throws(() => allocateCentsByWeights(100, [{ id: "a", weight: BigInt(-5) }]), RangeError);
  });
});
