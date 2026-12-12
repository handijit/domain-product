import type { DatabaseSync } from "node:sqlite";

import { columnsOf, mergeRows } from "@handijitcom/data";
import type { Row, TableDefinition } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { PRODUCT_TABLES } from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, q, unit } from "../support/db";

// The data contract's evidence (§14): the synced tables travel between two files through a sync
// package's apply and three-way merge.

const synced = Object.values(PRODUCT_TABLES).filter((table) => table.syncable);
const columnsFor = (table: TableDefinition): string[] =>
  Object.keys(columnsOf(table)).filter(
    (name) => table.columns[name]?.local !== true
  );
const rowsOf = (db: DatabaseSync, table: TableDefinition): Row[] =>
  db
    .prepare(
      `SELECT ${columnsFor(table).join(", ")} FROM ${table.name} ORDER BY id`
    )
    .all() as Row[];

/** Writes rows into a file as a sync package's apply step would: by id, every declared column. */
const apply = (
  db: DatabaseSync,
  table: TableDefinition,
  rows: readonly Row[]
): void => {
  const columns = columnsFor(table);
  const upsert = db.prepare(
    `INSERT INTO ${table.name} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})
     ON CONFLICT (id) DO UPDATE SET ${columns
       .filter((name) => name !== "id")
       .map((name) => `${name} = excluded.${name}`)
       .join(", ")}`
  );
  for (const row of rows)
    upsert.run(...columns.map((name) => row[name] as string | number | null));
};

const applyAll = (from: DatabaseSync, to: DatabaseSync): void => {
  to.exec("PRAGMA defer_foreign_keys = ON");
  to.exec("BEGIN");
  for (const table of synced) apply(to, table, rowsOf(from, table));
  to.exec("COMMIT");
};

describe("the data contract", () => {
  test("round trips the catalog between two files through a sync package's apply and merge", () => {
    const a = openService();
    const b = openService();
    const group = a.service.groups.save({
      id: null,
      parentId: null,
      name: "Kırtasiye",
    });
    const id = a.service.products.save(
      productInput("RT", {
        groupId: group,
        units: [{ unitId: unit("koli"), factor: q(120_000) }],
        barcode: "123",
        codes: [{ kind: "oem", code: "OEM" }],
      })
    );
    a.service.unitAliases.remember("NIU", unit("adet"));
    applyAll(a.db, b.db);
    for (const table of synced)
      expect(rowsOf(b.db, table)).toEqual(rowsOf(a.db, table));
    // The index is derived: each file builds its own.
    expect(b.service.search.rebuild()).toBe(1);
    expect(b.service.barcodes.lookup("123")).toEqual(
      a.service.barcodes.lookup("123")
    );
    expect(b.service.products.get(id)).toEqual(a.service.products.get(id));

    // Both change the card: the name on A, the brand on B; a three-way merge keeps both.
    const base = rowsOf(a.db, PRODUCT_TABLES.product)[0] as Row;
    a.service.products.save({
      ...a.service.products.get(id)!,
      name: "Yeni ad",
    });
    b.service.products.save({
      ...b.service.products.get(id)!,
      brand: "Yeni marka",
    });
    const merged = mergeRows({
      table: PRODUCT_TABLES.product,
      base,
      local: { row: rowsOf(a.db, PRODUCT_TABLES.product)[0] as Row, node: "A" },
      incoming: {
        row: rowsOf(b.db, PRODUCT_TABLES.product)[0] as Row,
        node: "B",
      },
      mergedAt: "2026-11-12T08:00:00.000Z",
    });
    expect(merged.conflicts).toEqual([]);
    expect(merged.row).toMatchObject({ name: "Yeni ad", brand: "Yeni marka" });
  });
});
