import { describe, expect, test } from "vitest";

import {
  combinationCount,
  combinations,
  defaultSku,
  variantGrid,
  variantKey,
  variantLabel,
} from "../../lib";
import type { Axis, AxisValues, Variant } from "../../lib";

const axis = (
  id: string,
  name: string,
  values: [id: string, value: string, shortCode: string][]
): Axis => ({
  id,
  version: 1,
  name,
  values: values.map(([valueId, value, shortCode]) => ({
    id: valueId,
    version: 1,
    value,
    shortCode,
  })),
});

const BEDEN = axis("beden", "Beden", [
  ["s", "S", "S"],
  ["m", "M", "M"],
  ["l", "L", ""],
]);
const RENK = axis("renk", "Renk", [
  ["syh", "Siyah", "SYH"],
  ["byz", "Beyaz", " "],
  ["acik", "açık mavi", ""],
]);
const KUMAS = axis("kumas", "Kumaş", [["pmk", "Pamuk", "PMK"]]);
const AXES = [BEDEN, RENK, KUMAS];

const variant = (
  id: string,
  axisValues: AxisValues,
  status: Variant["status"] = "active"
): Pick<Variant, "id" | "sku" | "axisValues" | "status"> => ({
  id,
  sku: id.toUpperCase(),
  axisValues,
  status,
});

describe("variantKey", () => {
  test("should join the pairs in the product's axis order, and say default for none", () => {
    expect(variantKey({ renk: "syh", beden: "m" }, ["beden", "renk"])).toBe(
      "beden:m|renk:syh"
    );
    expect(variantKey({ renk: "syh", beden: "m" }, ["renk", "beden"])).toBe(
      "renk:syh|beden:m"
    );
    expect(variantKey({ renk: "syh" }, ["beden", "renk"])).toBe("renk:syh");
    expect(variantKey({}, ["beden"])).toBe("default");
    expect(variantKey({ beden: "m" }, [])).toBe("default");
  });
});

describe("defaultSku", () => {
  test("should add each value's short code, else the value, upper case without spaces", () => {
    expect(
      defaultSku(" TS ", { beden: "m", renk: "syh" }, ["beden", "renk"], AXES)
    ).toBe("TS-M-SYH");
    expect(
      defaultSku("TS", { beden: "l", renk: "byz" }, ["beden", "renk"], AXES)
    ).toBe("TS-L-BEYAZ");
    expect(defaultSku("TS", { renk: "acik" }, ["renk"], AXES)).toBe(
      "TS-AÇIKMAVİ"
    );
  });

  test("should keep the code alone without values, and a value id it does not know", () => {
    expect(defaultSku("TS", {}, ["beden"], AXES)).toBe("TS");
    expect(defaultSku("TS", { beden: "xl" }, ["beden"], AXES)).toBe("TS-XL");
    expect(defaultSku("TS", { yok: "deger" }, ["yok"], AXES)).toBe("TS-DEGER");
  });
});

describe("variantLabel", () => {
  test("should name the values in axis order and leave out what it does not know", () => {
    expect(
      variantLabel({ renk: "syh", beden: "m" }, ["beden", "renk"], AXES)
    ).toBe("M / Siyah");
    expect(
      variantLabel({ renk: "syh", beden: "m" }, ["beden", "renk"], AXES, " - ")
    ).toBe("M - Siyah");
    expect(
      variantLabel({ beden: "xl", renk: "syh" }, ["beden", "renk"], AXES)
    ).toBe("Siyah");
    expect(variantLabel({}, ["beden"], AXES)).toBe("");
  });
});

describe("combinations", () => {
  test("should make every combination in axis order and each axis's value order", () => {
    expect(
      combinations(
        ["beden", "renk"],
        { beden: ["m", "s"], renk: ["syh"] },
        AXES
      )
    ).toEqual([
      { beden: "s", renk: "syh" },
      { beden: "m", renk: "syh" },
    ]);
  });

  test("should make one empty combination without axes, and none while an axis has no value", () => {
    expect(combinations([], {}, AXES)).toEqual([{}]);
    expect(combinations(["beden", "renk"], { beden: ["s"] }, AXES)).toEqual([]);
    expect(combinations(["beden"], { beden: ["yok"] }, AXES)).toEqual([]);
  });

  test("should keep the given order of an axis it does not know, each value once", () => {
    expect(combinations(["yok"], { yok: ["b", "a", "b"] }, AXES)).toEqual([
      { yok: "b" },
      { yok: "a" },
    ]);
  });
});

describe("combinationCount", () => {
  test("should multiply the number of values ticked on each axis", () => {
    expect(combinationCount([], {})).toBe(1);
    expect(
      combinationCount(["beden", "renk"], {
        beden: ["s", "m"],
        renk: ["syh", "byz", "acik"],
      })
    ).toBe(6);
    expect(combinationCount(["beden", "renk"], { beden: ["s"] })).toBe(0);
  });
});

describe("variantGrid", () => {
  test("should put the last axis across and the others down, active variants in the cells", () => {
    const grid = variantGrid(
      {
        axisIds: ["beden", "renk"],
        variants: [
          variant("s-syh", { beden: "s", renk: "syh" }),
          variant("m-byz", { beden: "m", renk: "byz" }),
          variant("m-syh", { beden: "m", renk: "syh" }),
          variant("l-syh", { beden: "l", renk: "syh" }, "passive"),
        ],
      },
      AXES
    );
    expect(grid).toEqual({
      rowTitle: "Beden",
      columnTitle: "Renk",
      columns: ["Siyah", "Beyaz"],
      rows: [
        { label: "S", cells: [{ variantId: "s-syh", sku: "S-SYH" }, null] },
        {
          label: "M",
          cells: [
            { variantId: "m-syh", sku: "M-SYH" },
            { variantId: "m-byz", sku: "M-BYZ" },
          ],
        },
      ],
    });
  });

  test("should join the axes down and leave out a row without a variant", () => {
    const grid = variantGrid(
      {
        axisIds: ["beden", "kumas", "renk"],
        variants: [variant("a", { beden: "s", kumas: "pmk", renk: "syh" })],
      },
      AXES,
      " · "
    );
    expect(grid.rowTitle).toBe("Beden · Kumaş");
    expect(grid.rows).toEqual([
      { label: "S · Pamuk", cells: [{ variantId: "a", sku: "A" }] },
    ]);
  });

  test("should give one column for one axis, and one cell for a product without axes", () => {
    expect(
      variantGrid(
        { axisIds: ["beden"], variants: [variant("s", { beden: "s" })] },
        AXES
      )
    ).toEqual({
      rowTitle: "Beden",
      columnTitle: "",
      columns: [""],
      rows: [{ label: "S", cells: [{ variantId: "s", sku: "S" }] }],
    });
    expect(
      variantGrid({ axisIds: ["yok"], variants: [variant("d", {})] }, AXES)
    ).toEqual({
      rowTitle: "",
      columnTitle: "",
      columns: [""],
      rows: [{ label: "", cells: [{ variantId: "d", sku: "D" }] }],
    });
    expect(
      variantGrid(
        { axisIds: [], variants: [variant("d", {}, "passive")] },
        AXES
      ).rows
    ).toEqual([]);
  });
});
