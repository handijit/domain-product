import { DatabaseSync } from "node:sqlite";

import {
  createDataContext,
  migrateDataTables,
  migrateModule,
} from "@handijitcom/data/sqlite";
import { describe, expect, it } from "vitest";

import {
  PART_QUALITY_CLASSES,
  PRODUCT_KINDS,
  STOCKLESS_KINDS,
} from "../../lib";
import {
  createProductService,
  migrateProductSchema,
  PRODUCT_SCHEMA_STEPS,
  PRODUCT_TABLES,
  productSchemaVersion,
  systemUnitId,
} from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, p, pct } from "../support/db";

// 2.2.0: the service engine's `catalog.product` card (engine-service-and-work-order §6): labour
// beside the other kinds, the support period in days, the part quality class; and schema step 3,
// which rebuilds the card's table for them under a 2.1 file's rows and its dependents' tables.

const issuesOf = (work: () => unknown): { field: string }[] => {
  try {
    work();
  } catch (error) {
    return (error as { fields: { field: string }[] }).fields;
  }
  throw new Error("expected a refusal");
};

describe("labour, the support period and the part quality class", () => {
  it("lists labour as a kind that keeps no stock, like a service", () => {
    expect(PRODUCT_KINDS).toContain("labor");
    expect(STOCKLESS_KINDS).toEqual(["service", "labor"]);
    expect(PART_QUALITY_CLASSES).toEqual(["original", "equivalent"]);
  });

  it("keeps no stock for labour, leaves it out of the line picker and gives stock back to goods", () => {
    const { service } = openService();
    expect(
      issuesOf(() =>
        service.products.save(
          productInput("ISC", { kind: "labor", trackStock: true })
        )
      )
    ).toEqual([
      { field: "trackStock", message: "İşçilik için stok tutulmaz." },
    ]);
    const labor = service.products.save(
      productInput("ISC", { kind: "labor", supportDays: 90 })
    );
    service.products.save(productInput("PRC"));
    expect(service.products.get(labor)).toMatchObject({
      kind: "labor",
      trackStock: false,
      supportDays: 90,
    });
    expect(service.variants.pick("").map((row) => row.sku)).toEqual(["PRC"]);
    expect(
      service.products.list({ kind: "labor" }).rows.map((row) => row.code)
    ).toEqual(["ISC"]);
    service.products.save({ ...service.products.get(labor)!, kind: "stock" });
    expect(service.products.get(labor)!.trackStock).toBe(true);
    service.products.save({
      ...service.products.get(labor)!,
      kind: "labor",
      trackStock: false,
    });
    expect(service.products.get(labor)!.trackStock).toBe(false);
  });

  it("keeps the support period and the quality class, a save that leaves them out keeps them, null clears", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("EKR", { supportDays: 180, qualityClass: "original" })
    );
    expect(service.products.get(id)).toMatchObject({
      supportDays: 180,
      qualityClass: "original",
    });
    const { supportDays, qualityClass, ...rest } = service.products.get(id)!;
    expect([supportDays, qualityClass]).toEqual([180, "original"]);
    service.products.save({ ...rest, description: "Ekran" });
    expect(service.products.get(id)).toMatchObject({
      description: "Ekran",
      supportDays: 180,
      qualityClass: "original",
    });
    service.products.save({
      ...service.products.get(id)!,
      supportDays: 0,
      qualityClass: "equivalent",
    });
    expect(service.products.get(id)).toMatchObject({
      supportDays: 0,
      qualityClass: "equivalent",
    });
    service.products.save({
      ...service.products.get(id)!,
      supportDays: null,
      qualityClass: null,
    });
    expect(service.products.get(id)).toMatchObject({
      supportDays: null,
      qualityClass: null,
    });
    expect(
      service.products.get(service.products.save(productInput("YENI")))
    ).toMatchObject({ supportDays: null, qualityClass: null });
  });

  it("refuses a support period that is no whole number of days from 0", () => {
    const { service } = openService();
    for (const supportDays of [-1, 1.5])
      expect(
        issuesOf(() =>
          service.products.save(productInput("D", { supportDays }))
        )
      ).toEqual([
        {
          field: "supportDays",
          message:
            "Destek süresi sıfır ya da daha büyük bir gün sayısı olmalı.",
        },
      ]);
  });

  it("takes a sector package's quality classes and refuses an unknown one as a programmer's mistake", () => {
    const { service } = openService({ qualityClasses: ["service_pack"] });
    const id = service.products.save(
      productInput("BAT", { qualityClass: "service_pack" })
    );
    expect(service.products.get(id)!.qualityClass).toBe("service_pack");
    expect(() =>
      service.products.save(productInput("X", { qualityClass: "used" }))
    ).toThrow("products.save: qualityClass is one of original, equivalent");
    expect(() => openService({ qualityClasses: ["Muadil"] })).toThrow(
      "createProductService: qualityClasses holds lower-case names"
    );
  });
});

/** A unit's id the shipped rows hold. */
const ADET = systemUnitId("adet");
const AT = "2026-12-01T00:00:00.000Z";
const P1 = "0193a3c4-7e21-7a3b-9c4d-0000000000b1";
const P2 = "0193a3c4-7e21-7a3b-9c4d-0000000000b2";
const V1 = "0193a3c4-7e21-7a3b-9c4d-0000000000c1";
const V2 = "0193a3c4-7e21-7a3b-9c4d-0000000000c2";
const B1 = "0193a3c4-7e21-7a3b-9c4d-0000000000d1";

/**
 * A file 2.1.0 made (steps 1 and 2) with cards, variants, a barcode, a price list line and the
 * search index, and a dependent package's table, index and trigger over the card (as
 * `@handijitcom/domain-stock`'s tables reference `product_product` and `product_variant`).
 */
const openFile21 = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateModule(db, {
    name: "product",
    steps: PRODUCT_SCHEMA_STEPS.slice(0, 2),
  });
  const product = db.prepare(
    `INSERT INTO product_product (id, version, created_at, updated_at, code, code_key, name, name_sort, kind, base_unit_id, track_stock, custom_json, custom_search, search)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  product.run(
    P1,
    4,
    AT,
    AT,
    "FLT",
    "flt",
    "Yağ filtresi",
    "yag filtresi",
    "stock",
    ADET,
    1,
    '{"renk":"sarı"}',
    "sari",
    "flt yag filtresi sari"
  );
  product.run(
    P2,
    2,
    AT,
    AT,
    "MON",
    "mon",
    "Montaj",
    "montaj",
    "service",
    ADET,
    0,
    "{}",
    "",
    "mon montaj"
  );
  const variant = db.prepare(
    `INSERT INTO product_variant (id, version, created_at, updated_at, product_id, sku, sku_key, purchase_price, sale_price)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)`
  );
  variant.run(V1, AT, AT, P1, "FLT", "flt", 1_000_000, 1_500_000);
  variant.run(V2, AT, AT, P2, "MON", "mon", null, 2_000_000);
  db.prepare(
    `INSERT INTO product_barcode (id, version, created_at, updated_at, code, code_key, variant_id)
     VALUES (?, 1, ?, ?, '8690000000011', '8690000000011', ?)`
  ).run(B1, AT, AT, V1);
  db.exec(`
CREATE TABLE stock_balance (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES product_product (id),
  variant_id TEXT NOT NULL REFERENCES product_variant (id),
  quantity INTEGER NOT NULL
);
CREATE INDEX stock_product_kind_idx ON product_product (kind, id);
CREATE TABLE stock_card_log (product_id TEXT, version INTEGER);
CREATE TRIGGER stock_card_follow AFTER UPDATE OF version ON product_product
BEGIN INSERT INTO stock_card_log VALUES (new.id, new.version); END;
INSERT INTO stock_balance VALUES ('s1', '${P1}', '${V1}', 120000);
`);
  const service = createProductService(createDataContext(db), {
    companyRate: () => pct(2000),
  });
  const list = service.priceLists.save({
    id: null,
    name: "Bayi",
    currency: "TRY",
  });
  service.priceLists.saveLine({
    id: null,
    priceListId: list,
    productId: P1 as never,
    price: p(1_400_000),
  });
  expect(service.search.rebuild()).toBe(2);
  return db;
};

/** What step 3 must keep: every product row with its rowid, the schema of the other tables. */
const snapshot = (db: DatabaseSync) => ({
  rows: db
    .prepare(
      "SELECT rowid, id, version, code, name, kind, track_stock, custom_json, search FROM product_product ORDER BY rowid"
    )
    .all(),
  schema: db
    .prepare(
      "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT IN ('product_product', 'product_schema') AND tbl_name <> 'product_component' ORDER BY name"
    )
    .all(),
  search: db
    .prepare("SELECT rowid, product_id FROM product_search_row ORDER BY rowid")
    .all(),
});

describe("schema step 3 (2.2.0)", { timeout: 30_000 }, () => {
  it("rebuilds a 2.1 file's card table and keeps its rows, indexes, trigger, search and every reference", () => {
    const db = openFile21();
    const before = snapshot(db);
    // Step 3 alone, then the later steps add their columns and tables beside it.
    expect(
      migrateModule(db, {
        name: "product",
        steps: PRODUCT_SCHEMA_STEPS.slice(0, 3),
      })
    ).toEqual({ from: 2, to: 3 });
    expect(snapshot(db)).toEqual(before);
    expect(migrateProductSchema(db)).toEqual({ from: 3, to: 7 });
    expect(productSchemaVersion(db)).toBe(7);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("PRAGMA defer_foreign_keys").get()).toEqual({
      defer_foreign_keys: 0,
    });

    // The columns, as `PRODUCT_TABLES` declares them, and the table's own indexes.
    const columns = (
      db.prepare("PRAGMA table_info(product_product)").all() as {
        name: string;
      }[]
    ).map((column) => column.name);
    expect(columns.slice(-4)).toEqual([
      "support_days",
      "quality_class",
      "work_type",
      "work_hours",
    ]);
    for (const column of Object.keys(PRODUCT_TABLES.product.columns))
      expect(columns).toContain(column);
    expect(
      (
        db
          .prepare(
            "SELECT name FROM sqlite_schema WHERE tbl_name = 'product_product' AND type <> 'table' ORDER BY name"
          )
          .all() as { name: string }[]
      ).map((row) => row.name)
    ).toEqual([
      "product_product_base_unit_idx",
      "product_product_code_idx",
      "product_product_code_length_idx",
      "product_product_group_idx",
      "product_product_name_sort_idx",
      "product_product_updated_idx",
      "sqlite_autoindex_product_product_1",
      "stock_card_follow",
      "stock_product_kind_idx",
    ]);

    // The service reads the old rows, finds them, and writes labour and the new fields.
    const service = createProductService(createDataContext(db), {
      companyRate: () => pct(2000),
    });
    expect(service.products.get(P1 as never)).toMatchObject({
      version: 4,
      kind: "stock",
      trackStock: true,
      customJson: '{"renk":"sarı"}',
      supportDays: null,
      qualityClass: null,
    });
    expect(service.search.products("yağ")).toEqual([P1]);
    expect(service.search.products("8690000000011")).toEqual([P1]);
    expect(
      db
        .prepare(
          "SELECT (SELECT count(*) FROM product_price_list_line) AS lines, (SELECT count(*) FROM stock_balance) AS balances"
        )
        .get()
    ).toEqual({ lines: 1, balances: 1 });
    service.products.save({
      ...service.products.get(P2 as never)!,
      kind: "labor",
      supportDays: 30,
    });
    expect(service.products.get(P2 as never)).toMatchObject({
      version: 3,
      kind: "labor",
      trackStock: false,
      supportDays: 30,
    });
    expect(db.prepare("SELECT * FROM stock_card_log").all()).toEqual([
      { product_id: P2, version: 3 },
    ]);

    // The references hold both ways: no row points at a missing card, no card in use goes.
    expect(() =>
      db
        .prepare(
          `INSERT INTO stock_balance VALUES ('s2', '0193a3c4-7e21-7a3b-9c4d-0000000000ff', '${V1}', 1)`
        )
        .run()
    ).toThrow("FOREIGN KEY constraint failed");
    expect(() =>
      db.prepare("DELETE FROM product_product WHERE id = ?").run(P1)
    ).toThrow("FOREIGN KEY constraint failed");
    expect(() =>
      db
        .prepare("UPDATE product_product SET kind = 'repair' WHERE id = ?")
        .run(P1)
    ).toThrow("CHECK constraint failed");
    expect(() =>
      db
        .prepare("UPDATE product_product SET support_days = -1 WHERE id = ?")
        .run(P1)
    ).toThrow("CHECK constraint failed");
    db.close();
  });

  it("runs inside the program's transaction and leaves its deferred keys as they were", () => {
    const db = openFile21();
    db.exec("BEGIN");
    db.exec("PRAGMA defer_foreign_keys = ON");
    expect(migrateProductSchema(db)).toEqual({ from: 2, to: 7 });
    expect(db.prepare("PRAGMA defer_foreign_keys").get()).toEqual({
      defer_foreign_keys: 1,
    });
    db.exec("COMMIT");
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    db.close();
  });

  it("refuses a file where a reference to the card has an ON DELETE action, and changes nothing", () => {
    const db = openFile21();
    db.exec(
      `CREATE TABLE stock_note (id TEXT PRIMARY KEY, product_id TEXT REFERENCES product_product (id) ON DELETE CASCADE);
       INSERT INTO stock_note VALUES ('n1', '${P1}');`
    );
    const before = snapshot(db);
    expect(() => migrateProductSchema(db)).toThrow(
      "product schema step 3: stock_note references product_product with an ON DELETE action"
    );
    expect(productSchemaVersion(db)).toBe(2);
    expect(snapshot(db)).toEqual(before);
    expect(db.prepare("SELECT count(*) AS n FROM stock_note").get()).toEqual({
      n: 1,
    });
    db.close();
  });
});
