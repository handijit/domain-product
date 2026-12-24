import { searchText, uniqueKey } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import { searchIndexTableSql } from "@handijitcom/data/node";
import type {
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";

import { SEED_AXES, SYSTEM_UNITS } from "@handijitcom/domain-product";

import { SEED_IDS } from "./fixed-ids";
import { PRODUCT_TABLES } from "./tables";

/**
 * Step 1 of the module's tables, as 1.0.0 made them (data contract 1.1; declared in
 * `PRODUCT_TABLES` as steps 2 and 3 left them).
 *
 * - Every table but the index carries the common columns: a UUIDv7 `id`, `version`, ISO 8601
 *   `created_at` and `updated_at`, `deleted_at` for a soft delete. Codes, stock codes, barcodes,
 *   unit symbols and axis names are unique among live rows through their folded keys
 *   (`uniqueKey`), never `COLLATE NOCASE`.
 * - Quantities are `Qty4` (a product unit's `factor`), prices `Price4`, the VAT rate `Pct2`.
 * - A product's, a group's and a price list's `name_sort` is the name's Turkish sort key
 *   (`@handijitcom/tr`'s `sortKeyTr`, whose binary order is `compareTr`'s): the product list
 *   walks `(name_sort, id)`, a group's children come in `(name_sort, id)` order.
 * - A product's `parts_changes` counts the writes that changed only its parts (variants, units,
 *   barcodes, codes, axes): each one moves the card's `version`, so a card read before is
 *   refused (`VERSION_CONFLICT`) instead of writing over them.
 * - A product's taxes and price terms: whether its prices include VAT, their ISO 4217 currency,
 *   whether stock is kept (never for a service), the ÖTV (`otv_kind` `percent` with `otv_rate`
 *   `Pct2`, or `fixed` with `otv_per_unit` `Price4`; GİB's four-digit `otv_code`), GİB's
 *   withholding and exemption codes and the stopaj rate. No CHECK ties two columns together: a
 *   sync merges field by field, and the service reads a half-merged ÖTV as none.
 * - Price lists (`price` `Price4` per base unit, `min_quantity` `Qty4`, `discount_rate` `Pct2`,
 *   the list's and the line's days); a list's name is unique among live lists.
 * - A product code's `kind` and a product's `serial_format` have no CHECK: a sector package adds
 *   its own (`createProductService`'s `codeKinds` and `serialFormats`, motor §4.13) without a
 *   migration, and the service checks every write against the built-in list plus those.
 * - Supplier and account references are polymorphic (`supplier_type`, `supplier_id`:
 *   `party.account`), since `@handijitcom/domain-party` is not a dependency of this module.
 * - `product_product_fts` is `@handijitcom/data`'s search index table (`searchIndexTableSql`) of
 *   each product's folded words, keyed by
 *   `product_search_row.rowid` (an explicit integer key a `VACUUM` keeps; a table's implicit rowid
 *   it may renumber).
 */
const PRODUCT_SCHEMA_SQL = `
CREATE TABLE product_unit (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  symbol_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('count', 'weight', 'length', 'area', 'volume', 'package', 'time')),
  decimals INTEGER NOT NULL DEFAULT 0 CHECK (decimals BETWEEN 0 AND 4),
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX product_unit_symbol_idx ON product_unit (symbol_key) WHERE deleted_at IS NULL;

CREATE TABLE product_group (
  ${COMMON_COLUMNS_SQL},
  parent_id TEXT REFERENCES product_group (id),
  name TEXT NOT NULL,
  name_sort TEXT NOT NULL DEFAULT '',
  code TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX product_group_parent_idx ON product_group (parent_id, name_sort, id);

CREATE TABLE product_axis (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX product_axis_name_idx ON product_axis (name_key) WHERE deleted_at IS NULL;

CREATE TABLE product_axis_value (
  ${COMMON_COLUMNS_SQL},
  axis_id TEXT NOT NULL REFERENCES product_axis (id),
  value TEXT NOT NULL,
  value_key TEXT NOT NULL,
  short_code TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX product_axis_value_key_idx ON product_axis_value (axis_id, value_key) WHERE deleted_at IS NULL;

CREATE TABLE product_product (
  ${COMMON_COLUMNS_SQL},
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  name TEXT NOT NULL,
  name_sort TEXT NOT NULL DEFAULT '',
  group_id TEXT REFERENCES product_group (id),
  brand TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'stock' CHECK (kind IN ('stock', 'consumable', 'asset', 'service')),
  base_unit_id TEXT NOT NULL REFERENCES product_unit (id),
  tracking TEXT NOT NULL DEFAULT 'none' CHECK (tracking IN ('none', 'lot', 'serial')),
  expiry_kind TEXT NOT NULL DEFAULT 'none' CHECK (expiry_kind IN ('none', 'use_by', 'best_before', 'shelf_life')),
  shelf_life_days INTEGER CHECK (shelf_life_days IS NULL OR shelf_life_days >= 0),
  issue_rule TEXT NOT NULL DEFAULT 'fefo' CHECK (issue_rule IN ('fefo', 'fifo', 'free')),
  serial_format TEXT NOT NULL DEFAULT 'free',
  has_variants INTEGER NOT NULL DEFAULT 0 CHECK (has_variants IN (0, 1)),
  vat_rate INTEGER NOT NULL DEFAULT 2000 CHECK (vat_rate BETWEEN 0 AND 10000),
  vat_inclusive INTEGER NOT NULL DEFAULT 0 CHECK (vat_inclusive IN (0, 1)),
  currency TEXT NOT NULL DEFAULT 'TRY' CHECK (length(currency) BETWEEN 3 AND 8) CHECK (currency = upper(currency)),
  track_stock INTEGER NOT NULL DEFAULT 1 CHECK (track_stock IN (0, 1)),
  otv_kind TEXT CHECK (otv_kind IS NULL OR otv_kind IN ('percent', 'fixed')),
  otv_rate INTEGER CHECK (otv_rate IS NULL OR otv_rate >= 0),
  otv_per_unit INTEGER CHECK (otv_per_unit IS NULL OR otv_per_unit >= 0),
  otv_code TEXT,
  withholding_code TEXT,
  exemption_code TEXT,
  withholding_tax_rate INTEGER CHECK (withholding_tax_rate IS NULL OR withholding_tax_rate BETWEEN 0 AND 10000),
  weight_g INTEGER CHECK (weight_g IS NULL OR weight_g >= 0),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'passive')),
  ozel TEXT NOT NULL DEFAULT '{}',
  ozel_search TEXT NOT NULL DEFAULT '',
  parts_changes INTEGER NOT NULL DEFAULT 0 CHECK (parts_changes >= 0),
  ${SEARCH_COLUMN_SQL}
);
CREATE UNIQUE INDEX product_product_code_idx ON product_product (code_key) WHERE deleted_at IS NULL;
CREATE INDEX product_product_name_sort_idx ON product_product (name_sort, id) WHERE deleted_at IS NULL;
CREATE INDEX product_product_updated_idx ON product_product (updated_at, id) WHERE deleted_at IS NULL;
CREATE INDEX product_product_group_idx ON product_product (group_id) WHERE deleted_at IS NULL;
CREATE INDEX product_product_base_unit_idx ON product_product (base_unit_id);

CREATE TABLE product_product_axis (
  ${COMMON_COLUMNS_SQL},
  product_id TEXT NOT NULL REFERENCES product_product (id),
  axis_id TEXT NOT NULL REFERENCES product_axis (id),
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX product_product_axis_idx ON product_product_axis (product_id, axis_id) WHERE deleted_at IS NULL;
CREATE INDEX product_product_axis_axis_idx ON product_product_axis (axis_id);

CREATE TABLE product_variant (
  ${COMMON_COLUMNS_SQL},
  product_id TEXT NOT NULL REFERENCES product_product (id),
  sku TEXT NOT NULL,
  sku_key TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  axis_values TEXT NOT NULL DEFAULT '{}',
  purchase_price INTEGER CHECK (purchase_price IS NULL OR purchase_price >= 0),
  sale_price INTEGER CHECK (sale_price IS NULL OR sale_price >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'passive')),
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX product_variant_sku_idx ON product_variant (sku_key) WHERE deleted_at IS NULL;
CREATE INDEX product_variant_product_idx ON product_variant (product_id, sort);

CREATE TABLE product_product_unit (
  ${COMMON_COLUMNS_SQL},
  product_id TEXT NOT NULL REFERENCES product_product (id),
  unit_id TEXT NOT NULL REFERENCES product_unit (id),
  factor INTEGER NOT NULL CHECK (factor > 0),
  is_purchase_default INTEGER NOT NULL DEFAULT 0 CHECK (is_purchase_default IN (0, 1)),
  is_sale_default INTEGER NOT NULL DEFAULT 0 CHECK (is_sale_default IN (0, 1))
);
CREATE UNIQUE INDEX product_product_unit_idx ON product_product_unit (product_id, unit_id) WHERE deleted_at IS NULL;
CREATE INDEX product_product_unit_unit_idx ON product_product_unit (unit_id);

CREATE TABLE product_barcode (
  ${COMMON_COLUMNS_SQL},
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  variant_id TEXT NOT NULL REFERENCES product_variant (id),
  product_unit_id TEXT REFERENCES product_product_unit (id),
  kind TEXT NOT NULL DEFAULT 'manufacturer' CHECK (kind IN ('manufacturer', 'supplier', 'internal', 'scale')),
  supplier_type TEXT CHECK (supplier_type IS NULL OR supplier_type = 'party.account'),
  supplier_id TEXT,
  CHECK ((supplier_type IS NULL) = (supplier_id IS NULL))
);
CREATE UNIQUE INDEX product_barcode_code_idx ON product_barcode (code_key) WHERE deleted_at IS NULL;
CREATE INDEX product_barcode_variant_idx ON product_barcode (variant_id);

CREATE TABLE product_product_code (
  ${COMMON_COLUMNS_SQL},
  product_id TEXT NOT NULL REFERENCES product_product (id),
  kind TEXT NOT NULL,
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  account_type TEXT CHECK (account_type IS NULL OR account_type = 'party.account'),
  account_id TEXT,
  CHECK ((account_type IS NULL) = (account_id IS NULL))
);
CREATE INDEX product_product_code_key_idx ON product_product_code (code_key) WHERE deleted_at IS NULL;
CREATE INDEX product_product_code_product_idx ON product_product_code (product_id);

CREATE TABLE product_supplier_item (
  ${COMMON_COLUMNS_SQL},
  supplier_type TEXT CHECK (supplier_type IS NULL OR supplier_type = 'party.account'),
  supplier_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('seller-code', 'name')),
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  variant_id TEXT NOT NULL REFERENCES product_variant (id),
  product_unit_id TEXT REFERENCES product_product_unit (id),
  CHECK ((supplier_type IS NULL) = (supplier_id IS NULL))
);
CREATE UNIQUE INDEX product_supplier_item_idx ON product_supplier_item (ifnull(supplier_id, ''), kind, code_key) WHERE deleted_at IS NULL;
CREATE INDEX product_supplier_item_variant_idx ON product_supplier_item (variant_id);

CREATE TABLE product_unit_alias (
  ${COMMON_COLUMNS_SQL},
  unit_code TEXT NOT NULL,
  unit_code_key TEXT NOT NULL,
  unit_id TEXT NOT NULL REFERENCES product_unit (id)
);
CREATE UNIQUE INDEX product_unit_alias_idx ON product_unit_alias (unit_code_key) WHERE deleted_at IS NULL;

CREATE TABLE product_price_list (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  name_sort TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'TRY' CHECK (length(currency) BETWEEN 3 AND 8) CHECK (currency = upper(currency)),
  vat_inclusive INTEGER NOT NULL DEFAULT 0 CHECK (vat_inclusive IN (0, 1)),
  valid_from TEXT CHECK (valid_from IS NULL OR length(valid_from) = 10),
  valid_to TEXT CHECK (valid_to IS NULL OR length(valid_to) = 10),
  ${SEARCH_COLUMN_SQL}
);
CREATE UNIQUE INDEX product_price_list_name_idx ON product_price_list (name_key) WHERE deleted_at IS NULL;
CREATE INDEX product_price_list_name_sort_idx ON product_price_list (name_sort, id) WHERE deleted_at IS NULL;

CREATE TABLE product_price_list_line (
  ${COMMON_COLUMNS_SQL},
  price_list_id TEXT NOT NULL REFERENCES product_price_list (id),
  product_id TEXT NOT NULL REFERENCES product_product (id),
  price INTEGER NOT NULL CHECK (price >= 0),
  min_quantity INTEGER NOT NULL DEFAULT 0 CHECK (min_quantity >= 0),
  discount_rate INTEGER NOT NULL DEFAULT 0 CHECK (discount_rate BETWEEN 0 AND 10000),
  valid_from TEXT CHECK (valid_from IS NULL OR length(valid_from) = 10),
  valid_to TEXT CHECK (valid_to IS NULL OR length(valid_to) = 10)
);
CREATE INDEX product_price_list_line_list_idx ON product_price_list_line (price_list_id, product_id, min_quantity) WHERE deleted_at IS NULL;
CREATE INDEX product_price_list_line_product_idx ON product_price_list_line (product_id);

CREATE TABLE product_search_row (
  rowid INTEGER PRIMARY KEY,
  product_id TEXT NOT NULL UNIQUE
);

${searchIndexTableSql("product_product_fts")};
`;

/**
 * The instant of every shipped row: the same in every file (UUIDv7 time 0), so two files that
 * hold the same shipped row hold it byte for byte.
 */
const SEED_AT = "1970-01-01T00:00:00.000Z";

/** The shipped units, axes and axis values, with their fixed ids (stock extraction SÇ8). */
const seedRows: ModuleStep = (db) => {
  const unit = db.prepare(
    `INSERT INTO product_unit (id, version, created_at, updated_at, name, symbol, symbol_key, kind, decimals, is_system, sort)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  SYSTEM_UNITS.forEach((row, index) => {
    unit.run(
      SEED_IDS.units[index] as string,
      SEED_AT,
      SEED_AT,
      row.name,
      row.symbol,
      uniqueKey(row.symbol),
      row.kind,
      row.decimals,
      index + 1
    );
  });
  const axis = db.prepare(
    `INSERT INTO product_axis (id, version, created_at, updated_at, name, name_key, sort)
     VALUES (?, 1, ?, ?, ?, ?, ?)`
  );
  const value = db.prepare(
    `INSERT INTO product_axis_value (id, version, created_at, updated_at, axis_id, value, value_key, short_code, sort)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)`
  );
  let valueIndex = 0;
  SEED_AXES.forEach((row, index) => {
    const axisId = SEED_IDS.axes[index] as string;
    axis.run(
      axisId,
      SEED_AT,
      SEED_AT,
      row.name,
      uniqueKey(row.name),
      index + 1
    );
    row.values.forEach(([text, shortCode], sort) => {
      value.run(
        SEED_IDS.values[valueIndex] as string,
        SEED_AT,
        SEED_AT,
        axisId,
        text,
        uniqueKey(text),
        shortCode,
        sort + 1
      );
      valueIndex += 1;
    });
  });
};

/**
 * Step 2 (2.0.0): `@handijitcom/domain-custom-field` 1.0 names the host's two columns in English
 * (`customValueColumns()`), so `ozel` and `ozel_search` become `custom_json` and `custom_search`
 * (ORTAK §8: after 1.0 every schema change is a new step). SQLite renames a column in place:
 * the values, the rows' `version` and the search index stay as they were.
 */
const RENAME_CUSTOM_COLUMNS_SQL = `
ALTER TABLE product_product RENAME COLUMN ozel TO custom_json;
ALTER TABLE product_product RENAME COLUMN ozel_search TO custom_search;
`;

/**
 * Step 3's card table, from step 1's text: step 2's names, `labor` among the kinds (no stock,
 * like a service), `support_days` and `quality_class` (open list, no CHECK).
 */
const PRODUCT_TABLE_STEP_3_SQL = (
  /CREATE TABLE product_product \([^;]*?\n\)/.exec(
    PRODUCT_SCHEMA_SQL
  ) as RegExpExecArray
)[0]
  .replace("'service')", "'service', 'labor')")
  .replace("ozel TEXT", "custom_json TEXT")
  .replace("ozel_search TEXT", "custom_search TEXT")
  .replace(
    /\n\)$/,
    ",\n  support_days INTEGER CHECK (support_days IS NULL OR support_days >= 0),\n  quality_class TEXT\n)"
  );

/**
 * Step 3 (2.2.0): a CHECK changes only by a rebuild, and foreign keys stay on inside the
 * migration's transaction. So the rows go aside with their rowids, the table is made again under
 * its own name and the rows come back with `defer_foreign_keys` on: other tables' references
 * (`@handijitcom/domain-stock`'s) never change and the commit checks them. The table's indexes and
 * triggers (another package's too) are made again from their SQL; the search index is untouched.
 * A reference with an `ON DELETE` action would act on the drop: such a file is refused.
 */
const rebuildProductTable = (
  db: SqlConnection,
  step: number,
  tableSql: string
): void => {
  const acting = db
    .prepare(
      `SELECT m.name AS child FROM sqlite_schema m, pragma_foreign_key_list(m.name) f
       WHERE m.type = 'table' AND f."table" = 'product_product' COLLATE NOCASE AND f.on_delete <> 'NO ACTION'`
    )
    .all() as { child: string }[];
  if (acting.length > 0)
    throw new Error(
      `product schema step ${String(step)}: ${acting.map((row) => row.child).join(", ")} references product_product with an ON DELETE action; the table cannot be rebuilt under it`
    );
  const kept = db
    .prepare(
      `SELECT sql FROM sqlite_schema
       WHERE tbl_name = 'product_product' AND type IN ('index', 'trigger') AND sql IS NOT NULL
       ORDER BY type, name`
    )
    .all() as { sql: string }[];
  const columns = (
    db.prepare("PRAGMA table_info(product_product)").all() as {
      name: string;
    }[]
  )
    .map((column) => `"${column.name}"`)
    .join(", ");
  const { defer_foreign_keys: deferred } = db
    .prepare("PRAGMA defer_foreign_keys")
    .get() as { defer_foreign_keys: number };
  db.exec("PRAGMA defer_foreign_keys = ON");
  try {
    db.exec(`
CREATE TEMP TABLE product_product_rebuild AS SELECT rowid AS rebuild_rowid, ${columns} FROM main.product_product;
DROP TABLE main.product_product;
${tableSql};
INSERT INTO main.product_product (rowid, ${columns}) SELECT rebuild_rowid, ${columns} FROM temp.product_product_rebuild;
DROP TABLE temp.product_product_rebuild;
`);
    for (const { sql } of kept) db.exec(sql);
  } finally {
    db.exec(`PRAGMA defer_foreign_keys = ${String(deferred)}`);
  }
};

/**
 * Step 4 (2.3.0, program-docs ux/oto-servis.md §1.11): a service's or labour's kind of work and
 * its hours, and the parts a card brings along (`product_component`).
 */
const PRODUCT_STEP_4_SQL = `
ALTER TABLE product_product ADD COLUMN work_type TEXT;
ALTER TABLE product_product ADD COLUMN work_hours INTEGER
  CHECK (work_hours IS NULL OR work_hours BETWEEN 1 AND 999);
CREATE TABLE product_component (
  ${COMMON_COLUMNS_SQL},
  product_id TEXT NOT NULL REFERENCES product_product (id),
  part_id TEXT NOT NULL REFERENCES product_product (id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX product_component_product_idx ON product_component (product_id) WHERE deleted_at IS NULL;
CREATE INDEX product_component_part_idx ON product_component (part_id) WHERE deleted_at IS NULL;
`;

/**
 * Step 5 (3.2.0): a variant's PLU, the rules a scale's labels are read with, and the names a card
 * is marked with. Existing rows are untouched: no PLU, no flag, no rule.
 */
const PRODUCT_STEP_5_SQL = `
ALTER TABLE product_variant ADD COLUMN scale_plu INTEGER
  CHECK (scale_plu IS NULL OR scale_plu BETWEEN 1 AND 9999999999);
CREATE UNIQUE INDEX product_variant_scale_plu_idx ON product_variant (scale_plu)
  WHERE scale_plu IS NOT NULL AND deleted_at IS NULL;
CREATE TABLE product_flag (
  ${COMMON_COLUMNS_SQL},
  product_id TEXT NOT NULL REFERENCES product_product (id),
  flag TEXT NOT NULL
);
CREATE UNIQUE INDEX product_flag_product_idx ON product_flag (product_id, flag) WHERE deleted_at IS NULL;
CREATE INDEX product_flag_flag_idx ON product_flag (flag, product_id) WHERE deleted_at IS NULL;
CREATE TABLE product_barcode_rule (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  prefix TEXT NOT NULL CHECK (prefix GLOB '2*' AND prefix NOT GLOB '*[^0-9]*'),
  item_digits INTEGER NOT NULL CHECK (item_digits >= 1),
  value_digits INTEGER NOT NULL CHECK (value_digits >= 1),
  decimals INTEGER NOT NULL CHECK (decimals BETWEEN 0 AND value_digits),
  measure TEXT NOT NULL CHECK (measure IN ('weight', 'price')),
  CHECK (length(prefix) + item_digits + value_digits = 12)
);
CREATE UNIQUE INDEX product_barcode_rule_prefix_idx ON product_barcode_rule (prefix) WHERE deleted_at IS NULL;
`;

/** Removed cards are in it too: their codes are not given again. */
const PRODUCT_STEP_6_SQL = `
CREATE INDEX product_product_code_length_idx ON product_product (LENGTH(code_key), code_key);
`;

const VAT_RATE_REQUIRED =
  /vat_rate INTEGER NOT NULL DEFAULT 2000 CHECK \([^)]*\)/;

/**
 * Step 7 (4.0.0): a card's VAT rate may be empty (the group's, else the company's, is taken), and
 * a group has a rate, another for buying, and a reason for 0 %. Every card keeps the rate it has;
 * `dropInheritedVatRates` empties the ones that say nothing, when the engine asks. The table is
 * made again from its own text, so the columns of the later steps are there too.
 */
const freeVatRate: ModuleStep = (db) => {
  const { sql } = db
    .prepare(
      "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'product_product'"
    )
    .get() as { sql: string };
  if (!VAT_RATE_REQUIRED.test(sql))
    throw new Error(
      "product schema step 7: product_product's vat_rate is not as step 1 made it"
    );
  rebuildProductTable(
    db,
    7,
    sql.replace(
      VAT_RATE_REQUIRED,
      "vat_rate INTEGER CHECK (vat_rate IS NULL OR vat_rate BETWEEN 0 AND 10000)"
    )
  );
  db.exec(`
ALTER TABLE product_group ADD COLUMN vat_rate INTEGER
  CHECK (vat_rate IS NULL OR vat_rate BETWEEN 0 AND 10000);
ALTER TABLE product_group ADD COLUMN purchase_vat_rate INTEGER
  CHECK (purchase_vat_rate IS NULL OR purchase_vat_rate BETWEEN 0 AND 10000);
ALTER TABLE product_group ADD COLUMN exemption_code TEXT;
`);
};

/**
 * Every step, in order: step `n` takes the tables from version `n - 1` to `n`. Step 1 is the
 * tables and the shipped rows of 1.0.0 (no file was made before it); step 2 renames the custom
 * field columns; step 3 rebuilds the card's table for `labor`, `support_days` and `quality_class`;
 * step 4 adds `work_type`, `work_hours` and the card's parts (`product_component`); step 5 adds
 * `scale_plu`, the flags (`product_flag`) and the scale label rules (`product_barcode_rule`);
 * step 6 the index the next code of a prefix is read from; step 7 lets a card be without a VAT
 * rate and gives a group one.
 */
const PRODUCT_SCHEMA_STEPS: readonly ModuleStep[] = [
  (db: SqlConnection): void => {
    db.exec(PRODUCT_SCHEMA_SQL);
    seedRows(db);
  },
  (db: SqlConnection): void => {
    db.exec(RENAME_CUSTOM_COLUMNS_SQL);
  },
  (db: SqlConnection): void => {
    rebuildProductTable(db, 3, PRODUCT_TABLE_STEP_3_SQL);
  },
  (db: SqlConnection): void => {
    db.exec(PRODUCT_STEP_4_SQL);
  },
  (db: SqlConnection): void => {
    db.exec(PRODUCT_STEP_5_SQL);
  },
  (db: SqlConnection): void => {
    db.exec(PRODUCT_STEP_6_SQL);
  },
  freeVatRate,
];

/** The version this package's service expects. */
const PRODUCT_SCHEMA_VERSION = PRODUCT_SCHEMA_STEPS.length;

/**
 * Brings the module's tables to `PRODUCT_SCHEMA_VERSION` in one transaction, recorded in
 * `product_schema` (`@handijitcom/data`'s `migrateModule`), after `migrateDataTables`. Idempotent; a
 * file whose tables are newer throws `SchemaTooNewError` and stays untouched.
 */
const migrateProductSchema = (
  db: SqlConnection,
  options: { transaction?: Transaction } = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "product",
    steps: PRODUCT_SCHEMA_STEPS,
    ...(options.transaction === undefined
      ? {}
      : { transaction: options.transaction }),
  });

/** The version recorded in `product_schema`, 0 before the first migration. */
const productSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "product");

/** What the store would fold into a product's `search` (the table's search fields). */
const productSearchText = (row: {
  code: string;
  name: string;
  brand: string;
  custom_search: string;
}): string => searchText(row.code, row.name, row.brand, row.custom_search);

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`, ORTAK §8): every engine declares it from here, so its name, layer, tables
 * and steps never drift between engines. It references no other module's tables (`after` is
 * empty).
 */
const PRODUCT_MODULE = Object.freeze({
  name: "product",
  layer: "domain",
  tables: Object.freeze(Object.values(PRODUCT_TABLES)),
  steps: PRODUCT_SCHEMA_STEPS,
  after: Object.freeze([]),
} as const);

export {
  PRODUCT_MODULE,
  migrateProductSchema,
  productSearchText,
  SEED_AT,
  PRODUCT_SCHEMA_STEPS,
  PRODUCT_SCHEMA_SQL,
  PRODUCT_SCHEMA_VERSION,
  productSchemaVersion,
};
