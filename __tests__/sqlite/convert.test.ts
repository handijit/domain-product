import { describe, expect, it } from "vitest";

import { productInput } from "../../lib/testing";
import { openService, q, unit } from "../support/db";

// The rounding of a unit conversion, pinned: the result is `Qty4`, rounded half away from zero
// (`@handijitcom/decimal`'s `mulDiv`, BigInt, exact). 1.0's `toBaseMilli` rounds with `Math.round`
// at a thousandth: the same for every quantity 1.0 converts (entered quantities are never
// negative there), and 2.0 keeps one more digit.

/** A seeded generator (mulberry32), so a failing case repeats. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 1.0's conversion: entered milli × factor milli / 1000, `Math.round`. */
const toBaseMilli1x = (enteredMilli: number, factorMilli: number): number =>
  Math.round((enteredMilli * factorMilli) / 1000);

/** Half away from zero, the policy the module promises (a zero is never -0). */
const halfAway = (numerator: number, denominator: number): number =>
  Math.sign(numerator) * Math.round(Math.abs(numerator) / denominator) + 0;

const withFactor = (factor: number) => {
  const { service } = openService();
  const id = service.products.save(
    productInput("P", { units: [{ unitId: unit("koli"), factor: q(factor) }] })
  );
  return { service, unitId: service.products.get(id)!.units[0]!.id };
};

describe("convert: rounding", () => {
  it("rounds a quantity that is not a whole multiple half away from zero", () => {
    // 1 koli = 1.5 adet.
    const { service, unitId } = withFactor(15_000);
    expect(service.convert.toBase(q(1), unitId)).toBe(2); // 1.5 → 2
    expect(service.convert.toBase(q(3), unitId)).toBe(5); // 4.5 → 5
    expect(service.convert.toBase(q(-1), unitId)).toBe(-2); // -1.5 → -2 (Math.round: -1)
    expect(service.convert.toBase(q(-3), unitId)).toBe(-5); // -4.5 → -5 (Math.round: -4)
    expect(service.convert.toBase(q(7), unitId)).toBe(11); // 10.5 → 11
    expect(service.convert.toBase(q(10_001), unitId)).toBe(15_002); // 15 001.5
    expect(service.convert.fromBase(q(1), unitId)).toBe(1); // 0.667 → 1
    expect(service.convert.fromBase(q(2), unitId)).toBe(1); // 1.333 → 1
    expect(service.convert.fromBase(q(-1), unitId)).toBe(-1);
    expect(service.convert.fromBase(q(-2), unitId)).toBe(-1);
    expect(service.convert.fromBase(q(0), unitId)).toBe(0);
    // 1 koli = 0.0003 adet: a half below the last digit, either way.
    const small = withFactor(3);
    expect(small.service.convert.fromBase(q(1), small.unitId)).toBe(3_333); // 3 333.33
    expect(small.service.convert.fromBase(q(2), small.unitId)).toBe(6_667); // 6 666.67
    expect(small.service.convert.toBase(q(5_000), small.unitId)).toBe(2); // 1.5 → 2
    expect(small.service.convert.toBase(q(-5_000), small.unitId)).toBe(-2);
  });

  it("agrees with half away from zero on random quantities and factors", () => {
    const next = random(20261112);
    const factors = [1, 3, 7, 15_000, 33_333, 120_000, 2_500_000];
    const worlds = factors.map((factor) => ({ factor, ...withFactor(factor) }));
    for (let round = 0; round < 3_000; round += 1) {
      const { factor, service, unitId } =
        worlds[Math.floor(next() * worlds.length)]!;
      const quantity =
        Math.floor(next() * 2_000_000) * (next() < 0.25 ? -1 : 1);
      expect(service.convert.toBase(q(quantity), unitId)).toBe(
        halfAway(quantity * factor, 10_000)
      );
      expect(service.convert.fromBase(q(quantity), unitId)).toBe(
        halfAway(quantity * 10_000, factor)
      );
    }
  });

  it("gives 1.0's base quantity for every positive quantity 1.0 converts, one digit finer", () => {
    const next = random(1_0_0);
    for (let round = 0; round < 3_000; round += 1) {
      const enteredMilli = 1 + Math.floor(next() * 500_000);
      const factorMilli = 1 + Math.floor(next() * 200_000);
      const { service, unitId } = withFactor(factorMilli * 10);
      const base = service.convert.toBase(q(enteredMilli * 10), unitId);
      const old = toBaseMilli1x(enteredMilli, factorMilli);
      // 2.0 keeps a ten-thousandth where 1.0 kept a thousandth: within half a thousandth.
      expect(Math.abs(base - old * 10)).toBeLessThanOrEqual(5);
      // Where 1.0's result was exact, 2.0's is the same number.
      if ((enteredMilli * factorMilli) % 1000 === 0)
        expect(base).toBe(old * 10);
      if (round > 40) break;
    }
  });
});
