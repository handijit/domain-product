import { describe, expect, it } from "vitest";

import type { ProductListInput } from "../../lib";
import { productInput } from "../../lib/testing";
import { openService, p } from "../support/db";

// The product list: keyset and offset pages over the three sorts, both ways, and its filters.

const world = () => {
  const t = openService();
  const { service } = t;
  const names = ["Zil", "Ağaç", "Çanta", "Bant", "Işık", "İğne", "Kalem"];
  const ids = names.map((name, index) => {
    t.advance(1_000);
    return service.products.save(
      productInput(`P${String(index + 1)}`, {
        name,
        kind: index % 3 === 0 ? "consumable" : "stock",
        status: index === 6 ? "passive" : "active",
        variants: [
          {
            id: null,
            key: "default",
            sku: `P${String(index + 1)}`,
            salePrice: p(index * 10_000),
          },
        ],
      })
    );
  });
  return { ...t, ids };
};

const walk = (
  list: (
    input: ProductListInput
  ) => ReturnType<
    ReturnType<typeof openService>["service"]["products"]["list"]
  >,
  input: ProductListInput
): string[] => {
  const codes: string[] = [];
  let after: ProductListInput["after"] = null;
  for (let page = 0; page < 20; page += 1) {
    const result = list({ ...input, after, limit: 2 });
    codes.push(...result.rows.map((row) => row.code));
    if (result.next === null) break;
    after = result.next;
  }
  return codes;
};

describe("products.list", () => {
  it("walks every sort both ways with keyset pages, as one long page has it", () => {
    const { service } = world();
    for (const sort of ["name", "code", "updated"] as const)
      for (const direction of ["asc", "desc"] as const) {
        const all = service.products.list({ sort, direction, limit: 100 });
        expect(all.next).toBeNull();
        expect(all.total).toBe(7);
        expect(walk(service.products.list, { sort, direction })).toEqual(
          all.rows.map((row) => row.code)
        );
      }
    expect(
      service.products.list({ sort: "name" }).rows.map((row) => row.name)
    ).toEqual(["Ağaç", "Bant", "Çanta", "Işık", "İğne", "Kalem", "Zil"]);
    expect(
      service.products.list({ sort: "updated", direction: "desc", limit: 1 })
        .rows[0]?.code
    ).toBe("P7");
  });

  it("pages by number too, and a cursor overrides the offset", () => {
    const { service } = world();
    const page = service.products.list({ sort: "code", offset: 2, limit: 2 });
    expect(page.rows.map((row) => row.code)).toEqual(["P3", "P4"]);
    expect(page.next).toEqual({
      key: expect.any(String),
      id: page.rows[1]!.id,
    });
    const after = service.products.list({
      sort: "code",
      offset: 5,
      after: page.next,
      limit: 2,
    });
    expect(after.rows.map((row) => row.code)).toEqual(["P5", "P6"]);
  });

  it("filters by ids, status, kind and words, and fills each row", () => {
    const { service, ids } = world();
    expect(
      service.products
        .list({ ids: [ids[1]!, ids[4]!], sort: "code" })
        .rows.map((row) => row.code)
    ).toEqual(["P2", "P5"]);
    expect(
      service.products.list({ status: "passive" }).rows.map((row) => row.code)
    ).toEqual(["P7"]);
    expect(service.products.list({ status: "active" }).total).toBe(6);
    expect(
      service.products
        .list({ kind: "consumable", sort: "code" })
        .rows.map((row) => row.code)
    ).toEqual(["P1", "P4", "P7"]);
    expect(
      service.products.list({
        kind: null,
        groupId: null,
        ids: null,
        after: null,
      }).total
    ).toBe(7);
    expect(service.products.list({ query: "ışık" }).rows).toMatchObject([
      {
        code: "P5",
        name: "Işık",
        groupId: null,
        groupName: null,
        unitSymbol: "adet",
        unitDecimals: 0,
        barcode: null,
        variantCount: 1,
        kind: "stock",
        tracking: "none",
        expiryKind: "none",
        salePrice: 40_000,
        status: "active",
      },
    ]);
    expect(service.products.list({ query: "yokböyle" })).toEqual({
      rows: [],
      total: 0,
      next: null,
    });
  });

  it("refuses an unknown sort, status or kind and a limit or offset out of range", () => {
    const { service } = openService();
    expect(() => service.products.list({ sort: "price" as never })).toThrow(
      "products.list: unknown sort price"
    );
    for (const limit of [0, 5001, 1.5])
      expect(() => service.products.list({ limit })).toThrow(
        "products.list: limit is 1 to 5000"
      );
    for (const offset of [-1, 0.5])
      expect(() => service.products.list({ offset })).toThrow(
        "products.list: offset is a whole number from 0"
      );
    expect(() => service.products.list({ status: "deleted" as never })).toThrow(
      TypeError
    );
    expect(() => service.products.list({ kind: "repair" as never })).toThrow(
      TypeError
    );
  });
});

describe("products: bulk actions and counts", () => {
  it("skips a product that is gone and tells no status change when nothing changed", () => {
    const { service, log } = openService();
    const id = service.products.save(productInput("A"));
    service.products.save(productInput("B", { status: "passive" }));
    const gone = "0193a3c4-7e21-7a3b-9c4d-000000000001" as never;
    expect(service.products.countActive()).toBe(1);
    expect(service.products.setStatus([gone], "passive")).toEqual({
      done: 0,
      skipped: [{ id: gone, code: "NOT_FOUND", reason: "Ürün bulunamadı." }],
    });
    expect(log.of("product.product.status_changed")).toEqual([]);
    expect(service.products.remove([gone])).toEqual({
      done: 0,
      skipped: [{ id: gone, code: "NOT_FOUND", reason: "Ürün bulunamadı." }],
    });
    expect(() => service.products.setStatus([id], "deleted" as never)).toThrow(
      TypeError
    );
    expect(service.products.setStatus([id], "active")).toEqual({
      done: 1,
      skipped: [],
    });
    expect(service.products.get(id)?.version).toBe(1);
  });
});
