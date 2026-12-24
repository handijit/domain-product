#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, and loads every entry by
# its published name as an ES module and as CommonJS, then runs real work through each: an
# internal EAN-13, a migrated file with a card saved, found and priced,
# and the test helpers. Run it after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/data@^2.0.0" "@handijitcom/decimal@^1.0.0" "@handijitcom/tr@^1.1.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { internalEan13, isProductError, isValidEan13 } from "@handijitcom/domain-product";
import { createProductService, migrateProductSchema, productRecord, systemUnitId } from "@handijitcom/domain-product/sqlite";
import { createEventLog, productInput } from "@handijitcom/domain-product/testing";

if (!isValidEan13(internalEan13("2900000", 1)))
  throw new Error("ESM: the pure entry is broken");

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateProductSchema(db);
const log = createEventLog();
const context = createDataContext(db);
const urun = createProductService(context, { companyRate: () => 2000, onEvent: log.onEvent });
const id = urun.products.save(productInput("U000001", { name: "Işıklı Kalem", barcode: "8690000000012" }));
let refused;
try {
  urun.products.save(productInput("u000001"));
} catch (error) {
  refused = error;
}
const found = urun.barcodes.lookup("8690000000012");
const price = urun.priceLists.resolve({ productId: id, date: "2026-12-12", quantity: 10_000 });
if (
  !found.found ||
  found.productId !== id ||
  urun.search.products("isikli")?.[0] !== id ||
  !isProductError(refused) ||
  price.source !== "none" ||
  log.of("product.product.saved").length !== 1 ||
  urun.products.get(id)?.baseUnitId !== systemUnitId("adet")
)
  throw new Error("ESM: the sqlite and testing entries are broken");
const record = productRecord(context, urun, { codePrefix: "P-" });
const made = record.save({ id: null, version: null, values: { name: "Filtre" } }, null);
if (record.get(made)?.code !== "P-000001")
  throw new Error("ESM: the product record is broken");
db.close();
console.log("@handijitcom/domain-product and its /sqlite, /testing entries: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");
const { createDataContext, migrateDataTables } = require("@handijitcom/data/sqlite");
const { combinations, ProductError } = require("@handijitcom/domain-product");
const { createProductService, migrateProductSchema, PRODUCT_SCHEMA_VERSION } = require("@handijitcom/domain-product/sqlite");
const { productInput } = require("@handijitcom/domain-product/testing");

if (combinations(["a"], { a: ["x", "y"] }, []).length !== 2 || new ProductError("x", "INVALID").name !== "ProductError")
  throw new Error("CJS: the pure entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
if (migrateProductSchema(db).to !== PRODUCT_SCHEMA_VERSION) throw new Error("CJS: the sqlite entry is broken");
const urun = createProductService(createDataContext(db), { companyRate: () => null });
const id = urun.products.save(productInput("K1"));
if (urun.products.list().rows[0].id !== id || urun.units.list().length !== 17)
  throw new Error("CJS: the sqlite and testing entries are broken");
console.log("@handijitcom/domain-product and its /sqlite, /testing entries: CJS OK");
JS

node esm.mjs
node cjs.cjs
