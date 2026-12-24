import { DatabaseSync } from "node:sqlite";

import {
  createDataContext,
  migrateDataTables,
  migrateModule,
} from "@handijitcom/data/sqlite";
import { compareTr } from "@handijitcom/tr";
import { describe, expect, it } from "vitest";

import { isProductError } from "../../lib";
import type { ProductInput, ProductError } from "../../lib";
import {
  createProductService,
  migrateProductSchema,
  productSchemaVersion,
  PRODUCT_SCHEMA_VERSION,
  PRODUCT_SCHEMA_STEPS,
} from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, p, pct, q, unit } from "../support/db";

// The service's paths the ported 1.x tests leave out: the group tree and moves, the card's axes,
// variants and units changing under supplier items, a purchase price left by a goods receipt,
// internal barcodes that collide, and a migration inside the program's own transaction.

const refusal = (work: () => unknown): ProductError => {
  try {
    work();
  } catch (error) {
    if (isProductError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

const SUPPLIER = "0193a3c4-7e21-7a3b-9c4d-0000000000aa" as never;

describe("groups.tree and groups.move", () => {
  it("builds the tree in Turkish order of the names and moves a group with its children", () => {
    const { service, db } = openService();
    const top = service.groups.save({
      id: null,
      parentId: null,
      name: "Kırtasiye",
    });
    const kalem = service.groups.save({
      id: null,
      parentId: top,
      name: "Kalem",
    });
    const canta = service.groups.save({
      id: null,
      parentId: null,
      name: "Çanta",
    });
    service.groups.save({ id: null, parentId: top, name: "Defter" });
    const tree = service.groups.tree();
    expect(
      tree.map((node) => [
        node.row.name,
        node.depth,
        node.children.map((child) => child.row.name),
      ])
    ).toEqual([
      ["Çanta", 0, []],
      ["Kırtasiye", 0, ["Defter", "Kalem"]],
    ]);
    service.groups.move(kalem, canta);
    expect(
      service.groups.list().find((group) => group.id === kalem)?.path
    ).toBe("Çanta › Kalem");
    service.groups.move(kalem, null, 2);
    expect(
      service.groups.list().find((group) => group.id === kalem)
    ).toMatchObject({ parentId: null, path: "Kalem", version: 3 });
    expect(
      refusal(() =>
        service.groups.move(
          "0193a3c4-7e21-7a3b-9c4d-000000000001" as never,
          null
        )
      ).code
    ).toBe("NOT_FOUND");
    // A parent another file's merge removed: the path starts at the group whose parent is gone.
    db.prepare(
      "UPDATE product_group SET deleted_at = updated_at WHERE id = ?"
    ).run(top);
    expect(service.groups.list().map((group) => group.path)).toEqual([
      "Çanta",
      "Defter",
      "Kalem",
    ]);
  });

  it("names a group by its whole path, however deep", () => {
    const { service } = openService();
    const a = service.groups.save({ id: null, parentId: null, name: "A" });
    const b = service.groups.save({ id: null, parentId: a, name: "B" });
    service.groups.save({ id: null, parentId: b, name: "C" });
    expect(service.groups.list().map((group) => group.path)).toEqual([
      "A",
      "A › B",
      "A › B › C",
    ]);
  });

  it("orders the tree, the group list and the product list by one Turkish key", () => {
    const { service } = openService();
    const names = [
      "Zil",
      "iğne",
      "Işık",
      "ılık",
      "İz",
      "a-b",
      "ab",
      "Ağaç",
      "kâr",
      "kar",
      "Çanta",
    ];
    for (const [index, name] of names.entries()) {
      service.groups.save({ id: null, parentId: null, name });
      service.products.save(productInput(`T${String(index)}`, { name }));
    }
    const expected = [...names].sort(compareTr);
    expect(service.groups.list().map((group) => group.name)).toEqual(expected);
    expect(service.groups.tree().map((node) => node.row.name)).toEqual(
      expected
    );
    expect(
      service.products.list({ sort: "name" }).rows.map((row) => row.name)
    ).toEqual(expected);
  });

  it("keeps one order for two groups of one path", () => {
    const { service } = openService();
    const ids = [
      service.groups.save({ id: null, parentId: null, name: "Aynı" }),
      service.groups.save({ id: null, parentId: null, name: "Aynı" }),
    ].sort();
    expect(service.groups.list().map((group) => group.id)).toEqual(ids);
  });
});

describe("a card whose axes, variants and units change", () => {
  it("reorders and drops the card's axes, keeping the kept ones' rows", () => {
    const { service, db } = openService();
    const [beden, renk] = service.axes.list();
    const id = service.products.save(
      productInput("AX", {
        axisIds: [beden!.id, renk!.id],
        variants: [
          {
            id: null,
            key: "a",
            sku: "AX-S",
            axisValues: { [beden!.id]: beden!.values[1]!.id },
          },
        ],
      })
    );
    const rows = () =>
      db
        .prepare(
          "SELECT axis_id, sort, deleted_at IS NULL AS live FROM product_product_axis WHERE product_id = ? ORDER BY created_at"
        )
        .all(id);
    const card = service.products.get(id)!;
    service.products.save({ ...card, axisIds: [renk!.id, beden!.id] });
    expect(rows()).toEqual([
      { axis_id: beden!.id, sort: 2, live: 1 },
      { axis_id: renk!.id, sort: 1, live: 1 },
    ]);
    service.products.save({
      ...service.products.get(id)!,
      axisIds: [beden!.id],
    });
    expect(rows()).toEqual([
      { axis_id: beden!.id, sort: 1, live: 1 },
      { axis_id: renk!.id, sort: 1, live: 0 },
    ]);
  });

  it("lets what a supplier calls a dropped variant go with it, and a dropped unit's go to the base unit", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("SI", {
        units: [{ unitId: unit("koli"), factor: q(120_000) }],
        variants: [
          { id: null, key: "a", sku: "SI-A" },
          { id: null, key: "b", sku: "SI-B" },
        ],
        barcodes: [
          {
            code: "8690000000012",
            variantKey: "a",
            kind: "supplier",
            supplierId: SUPPLIER,
          },
        ],
      })
    );
    const card = service.products.get(id)!;
    const [a, b] = card.variants;
    expect(card.barcodes[0]).toMatchObject({
      kind: "supplier",
      supplierId: SUPPLIER,
    });
    service.supplierItems.remember({
      supplierId: SUPPLIER,
      kind: "seller-code",
      code: "EGE-A",
      variantId: a!.id,
      productUnitId: card.units[0]!.id,
    });
    service.supplierItems.remember({
      supplierId: SUPPLIER,
      kind: "seller-code",
      code: "EGE-B",
      variantId: b!.id,
    });
    service.products.save({ ...card, variants: [a!], units: [] });
    expect(
      service.supplierItems.match(SUPPLIER, "seller-code", "EGE-B")
    ).toBeNull();
    expect(
      service.supplierItems.match(SUPPLIER, "seller-code", "EGE-A")
    ).toEqual({
      variantId: a!.id,
      productUnitId: null,
      kind: "seller-code",
      isOwn: true,
    });
  });

  it("takes a card that names no barcodes, codes, units or axes as one without them", () => {
    const { service } = openService();
    const input: ProductInput = {
      id: null,
      code: "BARE",
      name: "Yalın",
      baseUnitId: unit("adet"),
      variants: [{ id: null, key: "default", sku: "BARE" }],
    };
    const card = service.products.get(service.products.save(input))!;
    expect(card).toMatchObject({
      barcodes: [],
      codes: [],
      units: [],
      axisIds: [],
      vatRate: null,
      vat: { sale: { rate: 2000, source: "company" } },
      currency: "TRY",
      trackStock: true,
    });
  });

  it("reads axis values another file wrote as no object as none", () => {
    const { service, db } = openService();
    const id = service.products.save(productInput("AV"));
    db.prepare(
      "UPDATE product_variant SET axis_values = '[1]' WHERE product_id = ?"
    ).run(id);
    expect(service.products.get(id)!.variants[0]!.axisValues).toEqual({});
  });

  it("refuses custom values that are no text or no JSON object", () => {
    const { service } = openService();
    expect(
      refusal(() =>
        service.products.save(
          productInput("OZ", {
            custom: { custom_json: 5 as never, custom_search: "" },
          })
        )
      ).fields
    ).toEqual([{ field: "custom", message: "Özel alan değerleri okunamadı." }]);
    expect(
      refusal(() =>
        service.products.save(
          productInput("OZ", {
            custom: { custom_json: "bozuk", custom_search: "" },
          })
        )
      ).fields
    ).toEqual([{ field: "custom", message: "Özel alan değerleri okunamadı." }]);
  });
});

describe("variants.setPurchasePrice", () => {
  it("leaves a goods receipt's price on the card, and writes nothing for the same price", () => {
    const { service, log } = openService();
    const id = service.products.save(productInput("GR"));
    const variantId = service.products.get(id)!.variants[0]!.id;
    expect(service.variants.setPurchasePrice(variantId, p(125_000))).toBe(true);
    expect(service.variants.get(variantId)).toMatchObject({
      purchasePrice: 125_000,
      version: 2,
    });
    expect(service.variants.setPurchasePrice(variantId, p(125_000))).toBe(
      false
    );
    expect(service.variants.get(variantId)?.version).toBe(2);
    expect(log.of("product.variant.saved")).toHaveLength(1);
  });

  it("refuses a price below zero or no whole number, and a variant that is gone", () => {
    const { service } = openService();
    const id = service.products.save(productInput("GR"));
    const variantId = service.products.get(id)!.variants[0]!.id;
    for (const price of [-1, 1.5])
      expect(
        refusal(() =>
          service.variants.setPurchasePrice(variantId, price as never)
        ).fields
      ).toEqual([{ field: "purchasePrice", message: "Fiyat eksi olamaz." }]);
    service.products.remove([id]);
    expect(
      refusal(() => service.variants.setPurchasePrice(variantId, p(1))).code
    ).toBe("NOT_FOUND");
  });
});

describe("variants.setSalePrice", () => {
  it("writes the price alone, moves the card's version and tells both prices", () => {
    const { service, log } = openService();
    const id = service.products.save(productInput("SP"));
    const before = service.products.get(id)!;
    const { id: variantId, salePrice } = before.variants[0]!;
    log.clear();
    expect(service.variants.setSalePrice(variantId, p(425_000))).toBe(true);
    expect(service.variants.setSalePrice(variantId, p(425_000))).toBe(false);
    expect(service.variants.get(variantId)).toMatchObject({
      salePrice: 425_000,
      version: 2,
    });
    expect(log.events).toEqual([
      {
        type: "product.variant.priced",
        productId: id,
        variantId,
        before: salePrice,
        after: 425_000,
      },
    ]);
    // A card read before the raise does not write its old price back.
    expect(() => service.products.save(before)).toThrow(/başka bir yerde/);
    expect(
      refusal(() => service.variants.setSalePrice(variantId, p(-1))).fields
    ).toEqual([{ field: "salePrice", message: "Fiyat eksi olamaz." }]);
  });
});

describe("barcodes.generateInternal", () => {
  it("skips a code a barcode typed by hand already holds", () => {
    const { service } = openService();
    service.products.save(productInput("H", { barcode: "2900000000018" }));
    expect(service.barcodes.generateInternal()).toBe("2900000000025");
  });
});

describe("the full-text index", () => {
  it("takes out a card whose row another file's merge removed, and a card it never held", () => {
    const { service, db } = openService();
    const id = service.products.save(productInput("FT", { barcode: "123" }));
    expect(service.search.products("FT")).toEqual([id]);
    // A merge removed the card but left its barcode live: unlinking it indexes the card again.
    db.prepare(
      "UPDATE product_product SET deleted_at = updated_at WHERE id = ?"
    ).run(id);
    expect(service.barcodes.unlink("123")).toBe(true);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM product_product_fts WHERE product_product_fts MATCH 'ft*'"
        )
        .get()
    ).toEqual({ n: 0 });
    // A card a sync brought in has no row in the index until a rebuild; removing it is no error.
    const other = service.products.save(productInput("SY"));
    db.prepare("DELETE FROM product_search_row WHERE product_id = ?").run(
      other
    );
    expect(service.products.remove([other])).toEqual({ done: 1, skipped: [] });
  });
});

describe("migrateProductSchema", () => {
  it("runs inside the program's own transaction when it is given one", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    const calls: string[] = [];
    const transaction = <T>(work: () => T): T => {
      calls.push("begin");
      db.exec("SAVEPOINT program");
      const result = work();
      db.exec("RELEASE program");
      return result;
    };
    expect(migrateProductSchema(db, { transaction })).toEqual({
      from: 0,
      to: PRODUCT_SCHEMA_VERSION,
    });
    expect(calls).toEqual(["begin"]);
    expect(productSchemaVersion(db)).toBe(PRODUCT_SCHEMA_VERSION);
    expect(
      createProductService(createDataContext(db), {
        companyRate: () => pct(2000),
      }).units.list()
    ).toHaveLength(17);
  });

  it("renames a 1.0.0 file's custom field columns in step 2 and keeps their values", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    // A file 1.0.0 made: step 1 only, a card with custom values in `ozel` and `ozel_search`.
    migrateModule(db, {
      name: "product",
      steps: PRODUCT_SCHEMA_STEPS.slice(0, 1),
    });
    // Step 2 alone: step 3 rebuilds the table from step 2's columns.
    const { id: unitId } = db
      .prepare("SELECT id FROM product_unit ORDER BY sort LIMIT 1")
      .get() as { id: string };
    const id = "0193a3c4-7e21-7a3b-9c4d-0000000000a1";
    db.prepare(
      `INSERT INTO product_product (id, version, created_at, updated_at, code, code_key, name, base_unit_id, ozel, ozel_search)
       VALUES (?, 3, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', 'K1', 'k1', 'Kalem', ?, '{"renk":"mavi"}', 'mavi')`
    ).run(id, unitId);
    expect(
      migrateModule(db, {
        name: "product",
        steps: PRODUCT_SCHEMA_STEPS.slice(0, 2),
      })
    ).toEqual({ from: 1, to: 2 });
    const columns = (
      db.prepare("PRAGMA table_info(product_product)").all() as {
        name: string;
      }[]
    ).map((column) => column.name);
    expect(columns).toContain("custom_json");
    expect(columns).toContain("custom_search");
    expect(columns).not.toContain("ozel");
    expect(
      db
        .prepare(
          "SELECT version, custom_json, custom_search FROM product_product WHERE id = ?"
        )
        .get(id)
    ).toEqual({
      version: 3,
      custom_json: '{"renk":"mavi"}',
      custom_search: "mavi",
    });
    // The later steps keep them too; the service reads a file of its own version.
    migrateProductSchema(db);
    expect(
      createProductService(createDataContext(db), {
        companyRate: () => pct(2000),
      }).products.get(id as never)?.customJson
    ).toBe('{"renk":"mavi"}');
  });
});
