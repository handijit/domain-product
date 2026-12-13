import { describe, expect, it } from "vitest";

import { sortKeyTr } from "@handijitcom/tr";
import { isProductError, variantLabel } from "../../lib";
import type { AxisId, ProductId } from "../../lib";
import { productSearchText } from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, q, unit } from "../support/db";

// Randomized worlds over the card (the stock engine's invariants.property.test.ts, for the
// catalog's own promises): after every step of a seeded random sequence of saves, edits,
// removals, links and axis renames, the card's derived parts (the index, the sort key, the
// labels, the search text) equal what a rebuild from scratch gives, and nothing live points at
// something removed.

const random = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const NAMES = [
  "Kalem",
  "ışık",
  "Işık",
  "Çanta",
  "şişe",
  "Ağaç",
  "kâr",
  "Öz",
  "Zil",
  "uç",
];
const CODES = ["A", "a", "B", "Ç", "İ", "i", "X1", "x1", "Q"];

const runWorld = (seed: number, steps: number) => {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T =>
    items[Math.floor(next() * items.length)] as T;
  const t = openService();
  const { service, db } = t;
  const live = (): ProductId[] =>
    (
      db
        .prepare(
          "SELECT id FROM product_product WHERE deleted_at IS NULL ORDER BY id"
        )
        .all() as { id: string }[]
    ).map((r) => r.id);
  const axes = () => service.axes.list();
  const attempt = (work: () => unknown) => {
    try {
      work();
    } catch (error) {
      if (!isProductError(error)) throw error;
    }
  };
  const ops: Record<string, () => void> = {
    create: () => {
      const code = `${pick(CODES)}${String(Math.floor(next() * 5))}`;
      const withAxes = next() < 0.5;
      const axis = pick(axes().slice(0, 2));
      const values = axis.values.slice(0, 1 + Math.floor(next() * 3));
      attempt(() =>
        service.products.save(
          productInput(code, {
            name: `${pick(NAMES)} ${code}`,
            axisIds: withAxes ? [axis.id] : [],
            variants: withAxes
              ? values.map((value, index) => ({
                  id: null,
                  key: `k${String(index)}`,
                  sku: `${code}-${value.shortCode}`,
                  axisValues: { [axis.id]: value.id },
                }))
              : [{ id: null, key: "default", sku: code }],
            units:
              next() < 0.5
                ? [{ unitId: unit("koli"), factor: q(120_000) }]
                : [],
            barcodes:
              next() < 0.6
                ? [
                    {
                      code: `86${String(Math.floor(next() * 50))}`,
                      variantKey: withAxes ? "k0" : "default",
                    },
                  ]
                : [],
            codes: next() < 0.3 ? [{ kind: "oem", code: pick(CODES) }] : [],
          })
        )
      );
    },
    edit: () => {
      const ids = live();
      if (ids.length === 0) return;
      const card = service.products.get(pick(ids))!;
      attempt(() =>
        service.products.save({
          ...card,
          name: `${pick(NAMES)} ${String(Math.floor(next() * 9))}`,
          variants:
            card.variants.length > 1 && next() < 0.5
              ? card.variants.slice(1)
              : card.variants,
          barcodes:
            next() < 0.5
              ? []
              : card.barcodes.filter((b) =>
                  card.variants
                    .slice(card.variants.length > 1 ? 1 : 0)
                    .some((v) => v.id === b.variantKey)
                ),
          units: next() < 0.3 ? [] : card.units,
          codes:
            next() < 0.5
              ? [...card.codes, { kind: "old", code: pick(CODES) }]
              : card.codes,
        })
      );
    },
    remove: () => {
      const ids = live();
      if (ids.length > 0) service.products.remove([pick(ids)]);
    },
    link: () => {
      const ids = live();
      if (ids.length === 0) return;
      const card = service.products.get(pick(ids))!;
      attempt(() =>
        service.barcodes.link({
          code: `29${String(Math.floor(next() * 40))}`,
          variantId: pick(card.variants).id,
          unitId: next() < 0.5 ? null : unit("koli"),
        })
      );
    },
    unlink: () => {
      service.barcodes.unlink(`29${String(Math.floor(next() * 40))}`);
    },
    rename: () => {
      const axis = pick(axes().slice(0, 2));
      const value = pick(axis.values);
      attempt(() =>
        service.axes.save({
          id: axis.id,
          name: axis.name,
          values: axis.values.map((v) =>
            v.id === value.id
              ? {
                  ...v,
                  value: `${pick(NAMES)}${String(Math.floor(next() * 9))}`,
                }
              : v
          ),
        })
      );
    },
    status: () => {
      const ids = live();
      if (ids.length > 0)
        service.products.setStatus(
          [pick(ids)],
          next() < 0.5 ? "active" : "passive"
        );
    },
  };
  const names = Object.keys(ops);

  const check = (step: number) => {
    const problems: string[] = [];
    // Nothing live points at something removed.
    const dangling = db
      .prepare(
        `SELECT 'variant' AS what, v.id FROM product_variant v JOIN product_product p ON p.id = v.product_id WHERE v.deleted_at IS NULL AND p.deleted_at IS NOT NULL
         UNION ALL SELECT 'barcode', b.id FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id WHERE b.deleted_at IS NULL AND v.deleted_at IS NOT NULL
         UNION ALL SELECT 'barcode-unit', b.id FROM product_barcode b JOIN product_product_unit u ON u.id = b.product_unit_id WHERE b.deleted_at IS NULL AND u.deleted_at IS NOT NULL
         UNION ALL SELECT 'unit', u.id FROM product_product_unit u JOIN product_product p ON p.id = u.product_id WHERE u.deleted_at IS NULL AND p.deleted_at IS NOT NULL
         UNION ALL SELECT 'code', c.id FROM product_product_code c JOIN product_product p ON p.id = c.product_id WHERE c.deleted_at IS NULL AND p.deleted_at IS NOT NULL
         UNION ALL SELECT 'axis', a.id FROM product_product_axis a JOIN product_product p ON p.id = a.product_id WHERE a.deleted_at IS NULL AND p.deleted_at IS NOT NULL
         UNION ALL SELECT 'no-variant', p.id FROM product_product p WHERE p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM product_variant v WHERE v.product_id = p.id AND v.deleted_at IS NULL)`
      )
      .all() as { what: string; id: string }[];
    for (const row of dangling) problems.push(`dangling ${row.what} ${row.id}`);
    // The derived parts are what a rebuild gives.
    const allAxes = axes();
    for (const id of live()) {
      const card = service.products.get(id)!;
      const row = db
        .prepare("SELECT name_sort, search FROM product_product WHERE id = ?")
        .get(id) as { name_sort: string; search: string };
      if (row.name_sort !== sortKeyTr(card.name))
        problems.push(`sort key of ${card.code}`);
      if (
        row.search !==
        productSearchText({
          code: card.code,
          name: card.name,
          brand: card.brand,
          custom_search: "",
        })
      )
        problems.push(`search of ${card.code}`);
      for (const variant of card.variants)
        if (
          variant.label !==
          variantLabel(variant.axisValues, card.axisIds as AxisId[], allAxes)
        )
          problems.push(`label of ${variant.sku}`);
      if (!(service.search.products(card.code) ?? []).includes(id))
        problems.push(`search misses ${card.code}`);
      for (const barcode of card.barcodes) {
        const found = service.barcodes.lookup(barcode.code);
        if (!found.found || found.variantId !== barcode.variantKey)
          problems.push(`barcode ${barcode.code}`);
      }
    }
    const queries = [...NAMES, ...CODES, "86", "29"];
    const before = queries.map((query) => service.search.products(query));
    service.search.rebuild();
    const after = queries.map((query) => service.search.products(query));
    if (JSON.stringify(before) !== JSON.stringify(after))
      problems.push("index differs from a rebuild");
    const journal = t.data.journal.verify();
    if (!journal.ok) problems.push("journal broken");
    if (problems.length > 0)
      throw new Error(
        `seed ${String(seed)}, step ${String(step)}: ${problems.join("; ")}`
      );
  };

  for (let step = 0; step < steps; step += 1) {
    const op = ops[pick(names)] as () => void;
    op();
    check(step);
  }
  return live().length;
};

describe("randomized catalog worlds", () => {
  it("keeps every promise after every step", () => {
    let cards = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) cards += runWorld(seed, 60);
    expect(cards).toBeGreaterThan(0);
  }, 60_000);
});
