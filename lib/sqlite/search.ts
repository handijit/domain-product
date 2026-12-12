import { ftsQuery, uniqueKey } from "@handijitcom/data";
import { createSearchIndex } from "@handijitcom/data/node";
import type { SqlValue } from "@handijitcom/data/sqlite";

import type { ProductId } from "@handijitcom/domain-product";

import type { Internals } from "./context";

/** The full-text index of the product cards (`product_product_fts`). */
type ProductSearch = {
  /** Writes a product's words again (or takes it out when it is gone). */
  index: (productId: ProductId) => void;
  /** Takes a product out of the index. */
  remove: (productId: ProductId) => void;
  /**
   * The products a query finds, best first: an exact barcode, stock code or product code
   * first, then the words (each word a word's beginning, Turkish letters folded); null when
   * nothing is searchable.
   */
  match: (query: string, limit?: number) => ProductId[] | null;
  /**
   * Every product a query finds, as a condition on `p.id` for a list's SQL (no limit, no
   * rank: the list counts and sorts them itself); null when nothing is searchable.
   */
  filter: (query: string) => { sql: string; params: SqlValue[] } | null;
  /** Empties the index and writes every live product again. */
  rebuild: () => number;
};

const FTS = "product_product_fts";

// An exact barcode, stock code or product code: the matches a scan or a typed code means.
const EXACT_SQL = `SELECT v.product_id AS id FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
    WHERE b.code_key = ?1 AND b.deleted_at IS NULL AND v.deleted_at IS NULL
  UNION ALL SELECT product_id FROM product_variant WHERE sku_key = ?1 AND deleted_at IS NULL
  UNION ALL SELECT id FROM product_product WHERE code_key = ?1`;

const createProductSearch = (x: Internals): ProductSearch => {
  const { db } = x;
  let resetReady = false;

  /**
   * `@handijitcom/data`'s search index writes through this. An FTS5 table with
   * `contentless_delete` can leave the connection's last insert rowid at one of its own record
   * ids, past 2^53: node:sqlite then refuses to report it ("Value is too large to be represented
   * as a JavaScript number") for this statement and for the next write that inserts nothing. The
   * statement reads it as a bigint, and a one-row temporary table puts the connection's last
   * rowid back to a small number.
   */
  const run = (sql: string, ...params: SqlValue[]) => {
    const statement = db.prepare(sql) as ReturnType<typeof db.prepare> & {
      setReadBigInts?: (enabled: boolean) => void;
    };
    statement.setReadBigInts?.(true);
    const { changes } = statement.run(...params);
    if (!resetReady) {
      db.exec(
        "CREATE TEMP TABLE IF NOT EXISTS product_rowid_reset (x INTEGER)"
      );
      resetReady = true;
    }
    db.prepare(
      "INSERT OR REPLACE INTO product_rowid_reset (rowid, x) VALUES (1, 0)"
    ).run();
    return { changes: Number(changes), lastId: 0 };
  };
  const fts = createSearchIndex(
    {
      all: <T>(sql: string, ...params: SqlValue[]): T[] =>
        x.all<T>(sql, ...params),
      run,
    } as Parameters<typeof createSearchIndex>[0],
    FTS
  );

  const rowidOf = (productId: string): number | undefined =>
    x.get<{ rowid: number }>(
      "SELECT rowid FROM product_search_row WHERE product_id = ?",
      productId
    )?.rowid;

  const remove = (productId: ProductId): void => {
    const rowid = rowidOf(productId);
    if (rowid !== undefined) fts.remove(rowid);
  };

  const index = (productId: ProductId): void => {
    const product = x.get<{
      code: string;
      name: string;
      brand: string;
      custom_search: string;
    }>(
      "SELECT code, name, brand, custom_search FROM product_product WHERE id = ? AND deleted_at IS NULL",
      productId
    );
    if (product === undefined) {
      remove(productId);
      return;
    }
    const extra = x
      .all<{ value: string }>(
        `SELECT sku AS value FROM product_variant WHERE product_id = ?1 AND deleted_at IS NULL
         UNION ALL SELECT label FROM product_variant WHERE product_id = ?1 AND deleted_at IS NULL
         UNION ALL SELECT b.code FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
           WHERE v.product_id = ?1 AND b.deleted_at IS NULL AND v.deleted_at IS NULL
         UNION ALL SELECT code FROM product_product_code WHERE product_id = ?1 AND deleted_at IS NULL`,
        productId
      )
      .map((row) => row.value);
    const rowid =
      rowidOf(productId) ??
      (
        x.get<{ rowid: number }>(
          "INSERT INTO product_search_row (product_id) VALUES (?) RETURNING rowid",
          productId
        ) as { rowid: number }
      ).rowid;
    fts.put(
      rowid,
      product.code,
      product.name,
      product.brand,
      product.custom_search,
      ...extra
    );
  };

  const match = (query: string, limit = 5000): ProductId[] | null => {
    const rowids = fts.match(query, limit);
    if (rowids === null) return null;
    const exact = x.all<{ id: string }>(
      `SELECT e.id FROM (${EXACT_SQL}) e JOIN product_product p ON p.id = e.id AND p.deleted_at IS NULL`,
      uniqueKey(query)
    );
    const found = x.all<{ id: string }>(
      `SELECT r.product_id AS id FROM json_each(?) j JOIN product_search_row r ON r.rowid = j.value
       ORDER BY j.key`,
      JSON.stringify(rowids)
    );
    return [...new Set([...exact, ...found].map((row) => row.id))].slice(
      0,
      limit
    );
  };

  const filter = (
    query: string
  ): { sql: string; params: SqlValue[] } | null => {
    const words = ftsQuery(query);
    if (words === null) return null;
    return {
      sql: `p.id IN (${EXACT_SQL.replaceAll("?1", "?")}
        UNION ALL SELECT r.product_id FROM ${FTS} f JOIN product_search_row r ON r.rowid = f.rowid
          WHERE ${FTS} MATCH ?)`,
      params: Array<SqlValue>(3).fill(uniqueKey(query)).concat(words),
    };
  };

  const rebuild = (): number =>
    x.data.transaction(() => {
      fts.clear();
      const ids = x.all<{ id: string }>(
        "SELECT id FROM product_product WHERE deleted_at IS NULL ORDER BY id"
      );
      for (const { id } of ids) index(id);
      return ids.length;
    });

  return { index, remove, match, filter, rebuild };
};

export { createProductSearch };
export type { ProductSearch };
