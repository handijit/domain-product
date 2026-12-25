# @handijitcom/domain-product

> Formerly `@handijit/domain-product` 0.2.0 (unpublished); see [Migrating](#migrating-from-handijitdomain-product).

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-product.svg)](https://www.npmjs.com/package/@handijitcom/domain-product)
[![npm downloads](https://img.shields.io/npm/dm/@handijitcom/domain-product.svg)](https://www.npmjs.com/package/@handijitcom/domain-product)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-product.svg)](./LICENSE)

The one product card of Han Dijit's desktop programs (package catalog Ç8: every engine uses this
card, none extends it), in plain TypeScript on `@handijitcom/data`'s contract layer: **units** and
their conversions, the **product group tree**, **variant axes** and their values, **products**
with their **variants** (the size × colour grid), **product units** with carton barcodes,
**barcodes**, **product codes** (OEM, equivalent, manufacturer, supplier, old), what a
**supplier calls an item** and what a **unit code** outside GİB's list means, the card's
**taxes and price terms** (VAT basis, currency, ÖTV, withholding, exemption, stopaj, whether stock
is kept), **price lists** and the **resolution of a line's price** (account, list, day, least
quantity), Turkish-folded full-text search and Turkish sort keys. It carries no quantity,
movement or reservation: those are `@handijitcom/domain-stock`'s (catalog Ç9).

- **On the data contract.** Every table is declared with its class (`defineTable`), keyed by
  UUIDv7, with `version`, ISO 8601 times and soft deletes, written through data's record store
  and journal; quantities are `Qty4`, prices `Price4`, the VAT rate `Pct2`; codes, stock codes,
  barcodes, unit symbols and axis names are unique among live rows by their folded keys, never
  `COLLATE NOCASE`.
- **No dependencies.** Peers: `@handijitcom/data`, `@handijitcom/decimal`, `@handijitcom/tr`.
- **Three entries by environment**: `@handijitcom/domain-product` (pure: ids, model, inputs, closed
  lists, the shipped rows, `ProductError`, the sentences, EAN-13, the variant grid),
  `@handijitcom/domain-product/sqlite` (tables, migration, the service face;
  no Node import of its own, the connection comes with the host's data context) and
  `@handijitcom/domain-product/testing` (a card builder and an event log that refuses like the stock
  ledger's hooks).
- **A service face with in-transaction events** (data contract §3.2): the stock ledger refuses
  a removal or a change through the events' `refuse` (a product with movements keeps its base
  unit, a variant on a document stays) and follows the card; a hook that throws undoes the write.
- **Behaviour of Stok Takip 1.0, kept**: the product card's rules and sentences, the barcode,
  stock code and product code lookup with the default purchase and sale unit, linking an unknown
  barcode, the variant grid, axis value renames that relabel every variant,
  groups whose removal moves their products up, the shipped units whose symbol and kind stay.
  Its tests are ported here (`catalog`, `axes`, `barcode-link`, `factor-change`,
  `catalog-remove`, `product-remove-counted`, `variant-grid.helper`, the variant part of
  `product.helper`), over UUIDs and the contract's scales.
- **Fast at the specification's volume**: the list walks `(name_sort, id)` by keyset, a barcode
  is one unique-index probe, search is FTS5 with prefix indexes.
- **134 tests, 100 % coverage** of statements, branches, functions and lines, on real SQLite;
  seeded random worlds that check the card's derived parts after every step; a sync round trip
  between two files; the packed tarball installed and run in a clean project (ES modules and
  CommonJS).
- **Size** (gzip, unminified ESM): 7.1 kB pure, 30.7 kB `sqlite`, 0.8 kB `testing`.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [When to use it](#when-to-use-it)
- [Tables](#tables)
- [API reference](#api-reference)
- [Events](#events)
- [Guides](#guides)
- [Semantics](#semantics)
- [Departures from the extraction plan](#departures-from-the-extraction-plan)
- [Migrating from @handijit/domain-product](#migrating-from-handijitdomain-product)
- [Bundle size](#bundle-size)
- [TypeScript](#typescript)
- [FAQ and troubleshooting](#faq-and-troubleshooting)
- [Merged cards](#merged-cards)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [License](#license)

## Requirements

| Entry                                 | Runs in                                 | Needs                                                                                             |
| ------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `@handijitcom/domain-product`         | anywhere (main, data process, renderer) | `@handijitcom/data` ^2.15.0, `@handijitcom/decimal` ^1.0.0, `@handijitcom/tr` ^1.1.0              |
| `@handijitcom/domain-product/sqlite`  | the process that owns the database      | the above; a data context (`createDataContext`) over the program's connection (node:sqlite, FTS5) |
| `@handijitcom/domain-product/testing` | a test runner                           | the above                                                                                         |

Node.js 24 or later (or Electron's utility process, where node:sqlite and FTS5 work).

## Installation

```sh
npm install @handijitcom/domain-product @handijitcom/data @handijitcom/decimal @handijitcom/tr
```

## Quick start

```ts
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { asPrice4, asQty4 } from "@handijitcom/decimal";
import {
  createProductService,
  migrateProductSchema,
  systemUnitId,
} from "@handijitcom/domain-product/sqlite";

// A step of the program's migration chain: data's tables, then each package's
// (@handijitcom/engine-kit's migrateModules runs them in the contract's order).
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateProductSchema(db); // product_* tables, the shipped units and axes on fixed ids

const service = createProductService(createDataContext(db), {
  onEvent: (event) => engine.events.emit(event), // @handijitcom/engine-kit's hooks
});

const koli = systemUnitId("koli");
const productId = service.products.save({
  id: null,
  code: service.products.nextCode(), // "U000001"
  name: "Işıklı Kalem",
  baseUnitId: systemUnitId("adet"),
  units: [{ unitId: koli, factor: asQty4(120_000), isPurchaseDefault: true }], // 1 koli = 12 adet
  variants: [
    { id: null, key: "default", sku: "U000001", salePrice: asPrice4(250_000) },
  ],
  barcodes: [
    { code: "8690000000012", variantKey: "default" }, // one piece
    { code: "8690000000029", variantKey: "default", unitId: koli }, // a carton
  ],
});

service.barcodes.lookup("8690000000029"); // { found: true, unitSymbol: "koli", factor: 120000, … }
service.barcodes.lookup("u000001", "purchase"); // the stock code, in the default purchase unit (koli)
service.products.list({ query: "isikli", sort: "name", limit: 50 }); // { rows, total, next }
```

For an engine's migration chain, `PRODUCT_MODULE` (same entry) declares the module as
`@handijitcom/engine-kit`'s `defineEngineModule` takes it: `product`, layer `domain`, its tables and
steps, nothing before it but `data` and `enginekit`.

## When to use it

Use it for every product, service or item card of a program: the stock engine, the
pre-accounting engine's invoice lines, a cafeteria, a service desk's parts. Quantities, stock
movements, lots, serials, shelves, reservations and counts are `@handijitcom/domain-stock`'s. Price
lists and a line's price (account, list, day, least quantity) are here too; the tax
calculation itself is `@handijitcom/domain-tax`'s (the card's `otv` is its `OtvInput`, a resolved
price's `discountRates` its line discounts); rule-based tariffs are `domain-pricing`'s. It has no
sets and no menus. The screens of the card are the engine's.

## Tables

Every table starts with `product_` (package catalog §2.6) and is declared in `PRODUCT_TABLES`.

| Table                     | Class     | Synced | What                                                                                                       |
| ------------------------- | --------- | ------ | ---------------------------------------------------------------------------------------------------------- |
| `product_unit`            | main      | yes    | A unit of measure (Adet, Kilogram, Koli); the 17 shipped ones keep a fixed id, symbol and kind             |
| `product_group`           | main      | yes    | A node of the product group tree (`data`'s `createTree`), siblings by `name_sort`; never a cycle           |
| `product_axis`            | main      | yes    | A variant axis (Beden, Renk); unique name among live axes                                                  |
| `product_axis_value`      | main      | yes    | A value of an axis with the short code a stock code takes; unique within its axis                          |
| `product_product`         | main      | yes    | A card: code, name, group, base unit, tracking, expiry and issue rules, VAT, custom fields (`custom_json`) |
| `product_product_axis`    | main      | yes    | An axis a product's variants are made of, in the product's order                                           |
| `product_variant`         | main      | yes    | A variant (stock code, axis values, label, prices, a scale's PLU): what is counted, priced and moved       |
| `product_product_unit`    | main      | yes    | A unit of one product beside its base unit and its factor (`Qty4`: 1 koli of 12 adet = 120 000)            |
| `product_barcode`         | main      | yes    | A barcode of a variant, in its base unit or in a product unit (a carton barcode)                           |
| `product_product_code`    | main      | yes    | An OEM, equivalent, manufacturer, supplier or old code                                                     |
| `product_flag`            | main      | yes    | A name the program marks a card with (alcohol, tobacco, a cold chain); once per card                       |
| `product_barcode_rule`    | main      | yes    | How a scale's EAN-13 labels are read: prefix (unique), PLU and value digits, decimals, weight or price     |
| `product_supplier_item`   | main      | yes    | What a supplier (or every supplier) calls a variant, by its code or an item name, and in which unit        |
| `product_unit_alias`      | main      | yes    | A unit code outside GİB's list (NIU, BX) and the unit it is                                                |
| `product_price_list`      | main      | yes    | A price list: name (unique among live lists), currency, VAT basis, first and last day                      |
| `product_price_list_line` | main      | yes    | A product's price per base unit on a list (`Price4`), least quantity (`Qty4`), discount (`Pct2`), days     |
| `product_search_row`      | auxiliary | no     | This installation's integer key of a product in the full-text index (explicit, so a `VACUUM` keeps it)     |
| `product_product_fts`     | auxiliary | no     | The contentless FTS5 index of each product's folded words; rebuilt at will (`search.rebuild`)              |
| `product_schema`          | auxiliary | no     | The tables' version (`migrateProductSchema`, 1)                                                            |

Every table, index, id brand (`product.product`), event (`product.product.saved`), series key
(`product.product`, `product.internal_barcode`) and fixed-id seed (`SHA-256("product.<entity>|<key>")`)
carries the short name `product` (data contract §2). A product's, a group's and a price list's
`name_sort` is the name's `sortKeyTr` (`@handijitcom/tr`): its binary order is `compareTr`'s, so
the tree, the group list and the product list sort one way. A product's `parts_changes` counts
the writes that changed only its parts, so each one moves the card's `version`.

A product code's `kind`, a product's `serial_format` and its `quality_class` have no CHECK: a
sector package adds its own kinds, formats and part quality classes with `createProductService`'s
`codeKinds`, `serialFormats` and `qualityClasses` (motor §4.13) without a migration, and the
service checks every write against the built-in list plus those.

Supplier and account references are polymorphic (`supplier_type` / `account_type` =
`party.account`, data contract §2): this package does not depend on `@handijitcom/domain-party`.

Specification names (motor §4, stock plan) and code names:

| Specification                                                 | Code                                                             |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `birim_adi`, `kisaltma`, `tur`, `ondalik`, `sistem`           | `product_unit.name`, `symbol`, `kind`, `decimals`, `is_system`   |
| `ust_grup_id`, `grup_adi`, `grup_kodu`                        | `product_group.parent_id`, `name`, `code`                        |
| `eksen_adi`; `deger`, `kisa_kod`                              | `product_axis.name`; `product_axis_value.value`, `short_code`    |
| `urun_kodu`, `urun_adi`, `marka`, `urun_turu`, `ana_birim_id` | `product_product.code`, `name`, `brand`, `kind`, `base_unit_id`  |
| `izleme`, `skt_turu`, `raf_omru_gun`, `cikis_kurali`          | `tracking`, `expiry_kind`, `shelf_life_days`, `issue_rule`       |
| `kdv_orani`, `agirlik_gram`, `ozel_alanlar`                   | `vat_rate` (`Pct2`), `weight_g`, `custom_json` (JSON)            |
| `kdv_dahil`, `para_birimi`, `stok_takibi`                     | `vat_inclusive`, `currency`, `track_stock`                       |
| `otv_turu`, `otv_orani`, `otv_tutari`, `otv_kodu`             | `otv_kind`, `otv_rate` (`Pct2`), `otv_per_unit` (`Price4`)…      |
| `tevkifat_kodu`, `istisna_kodu`, `stopaj_orani`               | `withholding_code`, `exemption_code`, `withholding_tax_rate`     |
| `liste_adi`, `para_birimi`, `kdv_dahil`, `baslangic`, `bitis` | `product_price_list.name`, `currency`, `vat_inclusive`…          |
| `fiyat`, `en_az_miktar`, `iskonto_orani`                      | `product_price_list_line.price`, `min_quantity`, `discount_rate` |
| `stok_kodu`, `secenek_etiketi`, `alis_fiyati`, `satis_fiyati` | `product_variant.sku`, `label`, `purchase_price`, `sale_price`   |
| `carpan`, `alis_varsayilani`, `satis_varsayilani`             | `product_product_unit.factor` (`Qty4`), `is_purchase_default`…   |
| `barkod`, `barkod_turu`, `tedarikci_id`                       | `product_barcode.code`, `kind`, `supplier_id`                    |
| `kod_turu`, `kod`, `hesap_id`                                 | `product_product_code.kind`, `code`, `account_id`                |

The indexes and the query each one carries:

| Index                                                 | Query                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------- |
| `product_product_name_sort_idx (name_sort, id)`       | the list by name in Turkish order, keyset (`products.list`) |
| `product_product_code_idx (code_key)`, unique         | the list by code; a code's owner; `lookup` by product code  |
| `product_product_updated_idx (updated_at, id)`        | the list by last change                                     |
| `product_product_group_idx (group_id)`                | a group's products; moving them up when a group goes        |
| `product_group_parent_idx (parent_id, name_sort, id)` | a group's children in Turkish order; the tree's walks       |
| `product_variant_sku_idx (sku_key)`, unique           | `lookup` by stock code; a stock code's owner                |
| `product_variant_product_idx (product_id, …)`         | a card's variants in order                                  |
| `product_barcode_code_idx (code_key)`, unique         | `lookup` by barcode (the 50 ms scan)                        |
| `product_barcode_variant_idx (variant_id)`            | a card's barcodes                                           |
| `product_product_code_key_idx (code_key)`             | `codes.find` (e-İrsaliye's supplier code)                   |
| `product_supplier_item_idx`, unique                   | `supplierItems.match`                                       |
| `product_price_list_name_idx (name_key)`, unique      | a list's name is free                                       |
| `product_price_list_line_list_idx (list, product, …)` | `priceLists.resolve`, `lines`, the overlap check            |

## API reference

### Pure (`@handijitcom/domain-product`)

| Name                                                                                                                                                                        | What it does                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ProductError`, `isProductError`, `reviveProductError`, `invalidFields`                                                                                                     | The refusal: data's `ServiceError` with `INVALID`, `NOT_FOUND`, `CONFLICT` and the fields to correct.                                                                                                                                                     |
| `PRODUCT_TEXTS`, `mergeProductTexts(overrides)`, `fillText(text, values)`                                                                                                   | Every sentence (Turkish, 1.0's wording); a program replaces any of them.                                                                                                                                                                                  |
| `readScaleLabel(code, rules)`, `BARCODE_RULE_MEASURES`, `MAX_SCALE_PLU`                                                                                                     | A scale label's rule, PLU and value, by the longest matching prefix; null for another code or a wrong check digit.                                                                                                                                        |
| `ean13CheckDigit`, `isValidEan13`, `internalEan13(prefix, value)`                                                                                                           | EAN-13 check digits; the shop's own codes (`2900000…`).                                                                                                                                                                                                   |
| `variantKey`, `defaultSku`, `variantLabel`, `combinations`, `combinationCount`, `variantGrid`                                                                               | The size × colour model: keys, default stock codes, labels, the combinations of chosen values, the grid.                                                                                                                                                  |
| `UNIT_KINDS`, `PRODUCT_KINDS`, `STOCKLESS_KINDS`, `TRACKING_KINDS`, `EXPIRY_KINDS`, `ISSUE_RULES`, `SERIAL_FORMATS`, `PART_QUALITY_CLASSES`, `STATUSES`, `BARCODE_KINDS`, … | The lists: a closed one is the CHECK of its column; `PRODUCT_CODE_KINDS`, `SERIAL_FORMATS` and `PART_QUALITY_CLASSES` a sector package extends (`codeKinds`, `serialFormats`, `qualityClasses`). `STOCKLESS_KINDS` (`service`, `labor`) never keep stock. |
| `PRODUCT_FIELDS`, `PRODUCT_SORT_FIELDS`                                                                                                                                     | The product record's fields as `@handijitcom/engine-kit`'s `defineRecord` takes them, and the ones its list can be ordered by (see [The card as an engine's record](#the-card-as-an-engines-record)).                                                     |
| `replaceFirstCode(codes, kind, code)`                                                                                                                                       | A card's codes with `code` in the place of the first of its kind, for a form that shows one code of a kind (an OEM no).                                                                                                                                   |
| `unitCodeOf(symbol)`                                                                                                                                                        | GİB's unit code of a unit (`kg` → `KGM`); `C62` for one its list does not have (a box, a packet).                                                                                                                                                         |
| `SYSTEM_UNITS`, `SEED_AXES`, `BASE_FACTOR`, `PRODUCT_CODE_SERIES`, `INTERNAL_BARCODE_SERIES`, `MAX_AXES`, `MAX_VARIANTS`                                                    | The shipped rows (1.0's ids 1–17 and 1–4 / 1–14), the base factor (10 000) and the series.                                                                                                                                                                |

Types: the ids (`ProductId`, `VariantId`, `UnitId`, `ProductUnitId`, `AxisId`, `AxisValueId`,
`GroupId`, `AccountId`, …), the model (`Unit`, `Group`, `Axis`, `ProductDetail`,
`ProductListRow`, `ProductPage`, `ListCursor`, `Variant`, `Barcode`, `ProductCode`,
`ProductCodeRecord`, `LookupResult`, `ScanResult`, `ScaleLabel`, `BarcodeRule`, `BarcodeRuleLayout`, `VariantPick`, `SupplierItemMatch`, `BulkResult`,
`ProductOtv`, `PriceList`, `PriceListLine`, `PriceResolution`, `PriceSource`), the inputs
(`ProductInput`, `UnitInput`, `GroupInput`, `AxisInput`, `AxisValueInput`,
`ProductCodeSaveInput`, `ProductCodeSeries`, `ProductListInput`, `LinkBarcodeInput`, `BarcodeRuleInput`, `SupplierItemInput`,
`PriceListInput`, `PriceListListInput`, `PriceListLineInput`, `PriceResolveInput`, …) and the
events (`ProductEvent`, `Refuse`). `@handijitcom/domain-product/sqlite` adds `GroupNode` (data's
`TreeNode<Group>`), `PriceListsPart` and the record's `ProductRecord`, `ProductRecordOptions`,
`ProductRecordExtra`, `ProductRecordChange`, `ProductRecordRow`, `ProductRecordQuery`,
`ProductRecordSave`.

### SQLite (`@handijitcom/domain-product/sqlite`)

| Name                                                                                                         | What it does                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrateProductSchema(db, { transaction? })`, `productSchemaVersion(db)`                                     | The tables and the shipped rows, in one transaction (`product_schema`); a newer file throws `SchemaTooNewError`.                                                                          |
| `PRODUCT_TABLES`, `PRODUCT_SCHEMA_SQL`, `PRODUCT_SCHEMA_STEPS`, `PRODUCT_SCHEMA_VERSION`                     | The declarations and the migration (5 steps; `PRODUCT_SCHEMA_SQL` is step 1).                                                                                                             |
| `systemUnitId(symbol)`, `seedAxisId(name)`, `seedAxisValueId(axis, value)`, `fixedId`, `SEED_IDS`, `SEED_AT` | The shipped rows' fixed ids (`uuidV7From(0, SHA-256("product.<entity>                                                                                                                     | <key>"))`), the same in every file. |
| `createProductService(context, { onEvent?, texts?, codeKinds?, serialFormats?, qualityClasses?, flags? })`   | The service face (below); `codeKinds`, `serialFormats` and `qualityClasses` are a sector package's additions to the three open lists (lower-case names, `[a-z][a-z0-9_]{0,39}`).          |
| `productRecord(context, service, options?)`                                                                  | The card as `@handijitcom/engine-kit`'s `RecordService`: `{ list, get, find, save, remove, restore, undoInsert }` (see [The card as an engine's record](#the-card-as-an-engines-record)). |
| `productSearchText(row)`                                                                                     | What the store folds into a product's `search`.                                                                                                                                           |

`ProductService`:

| Part            | Methods                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `units`         | `list()` (shipped first, with usage), `save(input)` (a shipped unit's symbol and kind stay), `remove(id)` (only a user's unused unit)                                                                                                                                                                                                                                                                                                     |
| `groups`        | `list()` (paths, Turkish order, product counts), `tree()` (data's `buildTree`, siblings by `name_sort`), `save(input)`, `move(id, parentId, version?)` (a cycle is `INVALID` on `parentId`), `remove(id)` (products and sub-groups move up; `product.group.removing` may refuse)                                                                                                                                                          |
| `axes`          | `list()`, `save(input)` (the full value list; a used value stays; swaps go through a temporary key; relabels and reindexes), `saveValue(axisId, { id, version?, value, shortCode? })` (one value, the same checks, fields `value` and `shortCode`), `relabel(axisId)`                                                                                                                                                                     |
| `products`      | `get(id)`, `list({ query, ids, status, groupId, kind, flag, sort, direction, after, offset, limit })`, `save(card)`, `flags(id)`, `setStatus(ids, status)`, `remove(ids)`, `restore(ids)` (with what went with the cards; one whose code, stock code, PLU or barcode is another card's by now is skipped with why), `nextCode({ prefix, width? }?)` (`sort`: `name`, `code`, `updated`, `price`; `kind` and `groupId` take one or a list) |
| `variants`      | `get(id)` (with its product's line fields), `list(productId)`, `pick(query, limit)` (a line picker), `setPurchasePrice(id, price)` (a goods receipt's last price), `setSalePrice(id, price)` (a raise of many at once: the price alone, not the whole card)                                                                                                                                                                               |
| `barcodes`      | `lookup(code, purpose?)`, `resolve(code, purpose?)` (the same, then a scale label: see [Scale labels](#scale-labels)), `rules.list()`, `rules.save(rule)`, `rules.remove(id, version?)`, `link({ code, variantId, unitId })`, `unlink(code)`, `generateInternal()`                                                                                                                                                                        |
| `codes`         | `list(productId)`, `save({ id, version?, productId, kind, code, note?, accountId? })`, `remove(id, version?)` (one code beside the card's whole write; the index follows), `find(code, { kind?, accountId? })`                                                                                                                                                                                                                            |
| `supplierItems` | `match(supplierId, kind, code)`, `remember({ supplierId, kind, code, variantId, productUnitId })`                                                                                                                                                                                                                                                                                                                                         |
| `unitAliases`   | `resolve(unitCode)`, `remember(unitCode, unitId)`, `list()`                                                                                                                                                                                                                                                                                                                                                                               |
| `convert`       | `toBase(qty4, productUnitId)`, `fromBase(qty4, productUnitId)` (`@handijitcom/decimal`'s `mulDiv`, `Qty4`, half away from zero; see [Semantics](#semantics))                                                                                                                                                                                                                                                                              |
| `priceLists`    | `list({ query?, activeOn? })`, `get(id)`, `save({ id, version?, name, currency, pricesIncludeVat?, validFrom?, validTo? })`, `remove(id)` (with its lines), `restore(id)` (with those lines, while its name is free), `lines(listId, { productId? })`, `saveLine({ id, version?, priceListId, productId, price, minQuantity?, discountRate?, validFrom?, validTo? })`, `removeLine(id)`, `resolve(input)` (see [Prices](#prices))         |
| `search`        | `products(query, limit?)`, `rebuild()`                                                                                                                                                                                                                                                                                                                                                                                                    |

### Testing (`@handijitcom/domain-product/testing`)

| Name                        | What it does                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `productInput(code, opts?)` | A card for a test: "Ürün <code>", Adet, one variant `default`, `barcode` option.        |
| `createEventLog()`          | `onEvent`, `events`, `of(type)`, `refuse({ type, when?, message, field? })`, `clear()`. |

## Events

`onEvent` is told inside each write's transaction (`@handijitcom/engine-kit`'s `events.emit` fits as
it is). The `…ing` events come before the write and carry `refuse(message, field?)`: every
refusal of one save is collected with the card's own checks and answered as one `INVALID`; a
removal refused is skipped with its reason. A hook that throws undoes the whole write.

| Event                                                                            | When                                                                                          | The stock ledger (or the engine)                                                    |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `product.product.saving`                                                         | before a card is written (`before`, `input`)                                                  | refuses a base unit or tracking change once it moved; an IMEI format a serial lacks |
| `product.product.saved`                                                          | after                                                                                         | marks marketplace listings dirty                                                    |
| `product.variant.saved`                                                          | a variant added or changed (also by an axis value's new name), before `product.product.saved` | marks that variant's listings dirty                                                 |
| `product.variant.priced`                                                         | `variants.setSalePrice` gave a variant another price (`before`, `after`)                      | asks for its new shelf label                                                        |
| `product.variant.removing`                                                       | a variant left out of the card                                                                | keeps one with movements or document lines                                          |
| `product.product_unit.removing`                                                  | a unit left out of the card                                                                   | keeps one on a document or movement                                                 |
| `product.product.removing`                                                       | before a card goes                                                                            | keeps one with movements, documents, counts or scans                                |
| `product.product.removed`                                                        | after                                                                                         | drops a cancelled count's readings of it                                            |
| `product.group.removing`                                                         | before a group goes                                                                           | keeps one an open count's scope names                                               |
| `product.product.status_changed`, `product.barcode.linked`, `product.axis.saved` | after                                                                                         | follow the card                                                                     |

## Guides

### The card as one write

`products.save(card)` takes the whole card: its units, variants, barcodes, codes and axes are
full lists. A row left out goes (when no hook keeps it), a new one is added, a kept one is
changed in place and keeps its id, so documents and barcodes keep pointing at it. The card's
`version` and each variant's `version` are optimistic locks: a card read before someone else
saved it is refused with data's `VERSION_CONFLICT`; without them, the write goes over the
current card (1.0's screens send none). Every mistake of a card is answered at once, with its
field (`code`, `variants.<key>.sku`, `barcodes.<code>`, `units`, …), in 1.0's sentences.

### Carton barcodes and units

A barcode names its unit: none (or the base unit) for one piece, a product unit for a carton.
`lookup` answers the line's unit and `factor` (`Qty4`); a stock or product code typed on a
purchase or a sale takes the product's default purchase or sale unit, a barcode never.
`convert.toBase(quantity, productUnitId)` turns a carton count into base units, rounded half
away from zero.

A new code of a card is its last one. To change a barcode or a code and keep its place, name the
one it `replaces`: `{ code: "999", variantKey, replaces: "111" }`.

### Scale labels

A counter scale prints an EAN-13 of its own: a prefix, the product's PLU, the weight or the price,
the check digit. A rule says where each is; the PLU is on the variant (`scalePlu`), a number, so
`00007` and `7` are one.

```ts
service.barcodes.rules.save({
  id: null,
  name: "Tartı (gram)",
  prefix: "27",
  itemDigits: 5,
  valueDigits: 5, // prefix + PLU + value = 12 digits
  decimals: 3, // grams of a kilogram; 2 for kuruş of a price
  measure: "weight", // or "price"
});
const scan = service.barcodes.resolve("2700007012352");
// { found: true, unitSymbol: "kg", label: { plu: 7, quantity: 12350, amount: null, … }, … }
```

- A stored barcode, stock code or product code is found first, so the shop's own `2900000…` codes
  never read as a label. `label` is null for them.
- Two live rules never have one prefix; of nested ones (`27`, `270`) the longest reads.
- `quantity` (`Qty4`) is in the product's base unit: kilogram, gram, or through the kilogram or
  gram unit the card has. It is null for a card with neither, and on a price label, where `amount`
  (`Kurus`) is the line's amount and the program works out the quantity from its own price.
- A label whose PLU no variant has is `found: false` with its `label`: say the PLU is unknown
  rather than offering to link that one label.
- A rule has `@handijitcom/print`'s `VariableMeasureRule` fields (`kind` is `measure`), for printing.
  A GS1 code is `@handijitcom/print`'s `parseGs1`; look its GTIN up with `lookup`.

### The VAT rate

A card says its rate only when it differs. A new line takes the card's, else its nearest group's
that gives one, else the company's; the line then keeps its own.

```ts
const service = createProductService(context, {
  companyRate: () => companyVatRate(settings), // null: the program has no VAT
});
service.groups.save({ id: null, parentId: null, name: "Ekmek", vatRate: 100 });
service.vat.of(productId, "sale"); // { rate: 100, source: "group", groupName: "Ekmek", exemptionCode: null }
```

- `vatText(vat)` says it on a card: `%1, Ekmek grubundan`, `%20, Firma ayarından`.
- 0 % is a rate; `null` is none. Test with `??` or `=== null`, never by truth.
- A group's `purchaseVatRate` is taken when buying. `classRate` answers for cards the engine keeps
  apart without a group.
- A list the engine queries itself passes its rows' `id`, `groupId`, `vatRate` and `exemptionCode` to
  `service.vat.resolve(card, purpose)`; `product_product.vat_rate` alone may be NULL.
- `dropInheritedVatRates(db, { companyRate })` empties, once, the rates that say nothing. Call it in
  the engine's migration after the groups have their rates.

### Marks on a card

`flags` names what a program marks cards with: `createProductService(context, { flags: ["alcohol",
"tobacco"] })`. `products.save({ flags })` replaces a card's marks (left out, kept), `products.flags(id)`
reads them for a line, `products.list({ flag })` filters by them. What a mark forbids is the program's.

### The card as an engine's record

`productRecord` is what an engine gives `@handijitcom/engine-kit`'s `serviceRecordOps` for its
`catalog.product` and its services. The package knows no engine: the prefix, the kinds, the words
and the engine's own fields are options. engine-kit is not a dependency; the shapes match its
types.

```ts
import { PRODUCT_FIELDS, replaceFirstCode } from "@handijitcom/domain-product";
import { productRecord } from "@handijitcom/domain-product/sqlite";
import { defineRecord, serviceRecordOps } from "@handijitcom/engine-kit";

const { code, name, unit, sale_price, vat_rate, barcode, on_hand } =
  PRODUCT_FIELDS;
const PRODUCT = defineRecord({
  id: "product",
  channel: "catalog.product",
  fields: {
    code,
    name: { ...name, label: "Parça adı" }, // any word is the engine's
    unit,
    sale_price,
    vat_rate,
    barcode,
    on_hand,
    oem_code: { kind: "code", label: "OEM no" },
  },
  // …
});

const parts = productRecord(context, service, {
  kinds: ["stock", "consumable"], // a service is not there for this record
  codePrefix: "P-", // P-000124, after the highest P- number of the file
  onHand: (productIds) => stockOf(productIds), // Map of id → Qty4
  extra: {
    read: (card) => ({
      oem_code: card.codes.find((c) => c.kind === "oem")?.code ?? null,
    }),
    input: (draft, { value }) => ({
      ...draft,
      codes: replaceFirstCode(
        draft.codes ?? [],
        "oem",
        String(value("oem_code") ?? "")
      ),
    }),
    save: (productId, { values, card }) => {}, // a side table, an opening stock
    undoInsert: (productId) => {}, // takes that back when the import is undone
    filter: (filters) => null, // ids below the critical level, or null
  },
});
const operations = serviceRecordOps(PRODUCT, parts, world);

// Services: prices with VAT, the kind of work, the hours and the parts.
const services = productRecord(context, service, {
  kinds: ["service"],
  codePrefix: ({ value }) => (value("is_package") === true ? "MP-" : "H-"),
});
```

- **What a save leaves out stays.** Fields the definition does not have, and everything the record
  does not show (expiry, taxes, weight, status, other variants, units, barcodes and codes), go
  back as they are. The code is made once and never changes.
- **One variant is shown:** the card's first, with its prices and its first base-unit barcode. A
  row also has `variant_count`, `price_includes_vat` and `component_cards` (each part's `code`,
  `name`, `unit`, `quantity`, `is_gone`).
- **A card with several variants or barcodes** is written by the engine's own fields
  (`extra.input` may put `variants`, `units` and `barcodes` on the draft; a new card's variant has
  the key `default`) or by `products.save`. The record never drops them.
- **Prices with VAT:** `priceIncludesVat` marks a new card, and a saved one when a price is given.
  It is true by default for a record of services and labour only.
- **An import finds its cards** by `find`: a name, a code or the shown barcode through an index, compared
  as `uniqueKey` compares them ("IŞIK", "ışık" and "Isik" are one); no list of the cards is read.
- **Order:** `code`, `name` and `sale_price` (`PRODUCT_SORT_FIELDS`). Give the other text and
  number columns `sortable: false`; asked for one of them, the list comes by name.
- **Refusals** carry the record's field names (`vat_rate`, `barcode`). A removal under an older
  version is `CONFLICT` (`versionConflict`); one a hook refuses is `CONFLICT` (`productInUse`)
  with the hook's sentence. `undoInsert` runs `extra.undoInsert` first and undoes it when the card
  stays.

### Custom fields

`product_product` carries `@handijitcom/domain-custom-field`'s two host columns
(`custom_json`, `custom_search`; `customValueColumns()` of its 1.0). The caller validates the
values against the field definitions and passes what `customValuesPatch` gives as
`custom: { custom_json, custom_search }`; the searchable values go into `search` and the index.
Left out, a card keeps its own. A card's `customJson` is the column as stored. Files made by
1.0.0 had `ozel` and `ozel_search`: schema step 2 renames them in place.

## Semantics

- **Prices** (the bookkeeping engine's `catalog.resolvePrice`): <a id="prices"></a>
  `priceLists.resolve({ productId, variantId?, priceListId?, accountPriceListId?,
accountDiscountRate?, date, quantity })` tries the document's list, then the account's (both
  come from the caller: the account is `@handijitcom/domain-party`'s `price_list_id` and
  `discount_rate`), then the card. On a list it takes the product's line that holds on the day
  (the list's days and the line's own, both inclusive, null open) with the largest least
  quantity not above the quantity (in base units); the card gives the variant's sale price (the
  sole variant's when none is named; none for a product of several). It answers `price`
  (`Price4` per base unit, before discounts; null when there is none), `currency` and
  `priceIncludesVat` (the list's or the card's), `discountRates` (the line's, then the
  account's, zeros left out: `@handijitcom/domain-tax`'s sequential `discountRates`), `source`
  (`price_list`, `card`, `none`), `priceListId`, `lineId` and `minQuantity`. Lines of one
  product and least quantity on one list never share a day (`lineOverlap`); a list's currency
  is fixed once it has lines.
- **The card's terms**: `priceIncludesVat`, `currency` (ISO 4217, upper case),
  `trackStock` (never for a service or labour), `otv` (`@handijitcom/domain-tax`'s `OtvInput`: `percent` with
  `rate`, or `fixed` with `perUnit`, and GİB's four-digit list code), `withholdingCode` and
  `exemptionCode` (GİB's three-digit codes), `withholdingTaxRate` (stopaj), `supportDays` (the
  support period in whole days, which the service engine's delivery receipt prints) and
  `qualityClass` (the part's quality class), `workType` (a service's or labour's kind of work,
  the program's own code, up to 64 characters), `workHours` (how long it takes, whole hours 1 to 999) and `components` (the parts the card brings along: live goods cards, each once, not
  itself, with a quantity above 0; their prices are their own). Each one left out of a save keeps the card's own, so the stock engine's saves never clear them. The codes are
  checked for their form here and against GİB's lists on the document's day by
  `@handijitcom/domain-tax`. An ÖTV whose kind and amount a field-by-field sync merge split reads as
  none (no CHECK ties the columns, so the merge never fails).
- **Search** (data contract §8.1): `search.products(query)` gives an exact barcode, stock code or
  product code first, then FTS5 matches of every word's beginning, Turkish letters folded
  (`data.ftsQuery`); the index holds the code, name, brand, custom values, stock codes, labels,
  barcodes and product codes. The index is `@handijitcom/data`'s (`searchIndexTableSql`,
  `createSearchIndex`). It is keyed by `product_search_row.rowid`, an explicit integer key
  (a `VACUUM` renumbers a table's implicit rowids). node:sqlite cannot report FTS5's internal
  rowids past 2^53 with `contentless_delete`; the index writes read them as bigints and reset the
  connection's last rowid.
- **Sort** (§6): the list by name follows `sortKeyTr(name)` in `name_sort`, by code the folded
  key, by change `updated_at`; ties by id. `next` is the keyset cursor of the next page. With a
  query, `total` counts every card the words find, however many.
- **Groups**: `name_sort` is the name's `sortKeyTr`; `tree()` gives siblings in that order,
  `list()` the whole paths by the same key. A cycle another node's merge
  made never hangs a read: its groups come up as top groups.
- **Rounding of a conversion**: `convert` answers `Qty4` rounded half away from zero (exact,
  BigInt). 1.0 rounded with `Math.round` at a thousandth (`toBaseMilli`); the two agree on every
  quantity 1.0 converted (entered quantities, never negative) within 1.0's precision, and on
  every positive half. Only a negative half differs (−1.5 → −2 here, −1 with `Math.round`).
- **Uniqueness** (§8.4): folded keys among live rows; a removed card's codes and barcodes are free
  again. Within one save, a name or stock code that a renamed value or variant lets go may be
  taken by another (two swapping, or a new one taking it), whatever their order in the list.
- **Soft delete** (§9.1): removals set `deleted_at`; removed rows stay for history and sync.
- **Locks** (§3): see [The card as one write](#the-card-as-one-write). A write that changes
  only a card's parts (a variant, a unit, a barcode, a code) moves the card's `version` too, so a
  card read before it is refused with `VERSION_CONFLICT`. Units, groups and axes
  take an optional `version` the same way.
- **Shipped rows**: created at migration with instant `1970-01-01T00:00:00.000Z` and fixed ids, the
  same bytes in every file; a shipped unit's symbol and kind never change, its name and decimals
  may.
- **Series**: product codes `product.product` (`U` + 6 digits, the node's number prefix first); a
  code typed by hand in that form moves the series past it; internal barcodes
  `product.internal_barcode` (`2900000…`, no node prefix).

## Departures from the extraction plan

Stock extraction §5.1 sketches this service face; where the package differs, and why:

| §5.1                                                                                                            | Here                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `products.list` with stock filters and a quantity sort                                                          | Not here: quantities are `@handijitcom/domain-stock`'s and this package depends on nothing above it (§5's direction). The engine joins `stock_` totals to a page of `products.list` (`ids` narrows it).                                                                                            |
| `variants.generate(productId, axisValueIds[][])`, `variants.save`                                               | The card is one write: variants are saved with `products.save`. Generating them is 1.0's screen draft (`generateVariants`); the pure `combinations`, `variantKey` and `defaultSku` are exported for it.                                                                                            |
| Events `product.product.removing`, `product.variant.removing`, `product.product.saved`, `product.variant.saved` | All four, under the short name `product` (PAKET_ADLARI §3.3), and also `product.product.saving`, `product.variant.priced`, `product.product.removed`, `product.product.status_changed`, `product.product_unit.removing`, `product.group.removing`, `product.barcode.linked`, `product.axis.saved`. |
| `codes.save`                                                                                                    | Tells no event: codes only feed the search index, which the package keeps itself.                                                                                                                                                                                                                  |
| `units.remove` of a unit in use: `ProductError('IN_USE')`                                                       | `ProductError('CONFLICT')`, 1.0's code, as for every refusal the data forbids (an axis value in use); `ProductErrorCode` is `INVALID`, `NOT_FOUND` or `CONFLICT`. The message tells the reason.                                                                                                    |
| `convert` "with decimal"                                                                                        | Yes; its rounding (half away from zero) differs from 1.0's `Math.round` only on a negative half (see [Semantics](#semantics)).                                                                                                                                                                     |

## Migrating from @handijit/domain-product

1.0.0 is 0.2.0 under the `@handijitcom` scope with the changes made before the first
release. An archive build and this one were run side by side on 138,026 random calls of the pure
functions and 60,000 service calls on SQLite (names mapped); every difference is one of these:

| Before (0.2.0)                                                                  | Now (1.0.0)                                                                                   |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@handijit/data` ^0.9, `@handijit/decimal` ^0.1, `@handijit/tr` ^1.3            | `@handijitcom/data` ^2.15.0, `@handijitcom/decimal` ^1.0.0, `@handijitcom/tr` ^1.1.0          |
| `UrunError`, `isUrunError`, `reviveUrunError`, `UrunErrorCode`                  | `ProductError`, `isProductError`, `reviveProductError`, `ProductErrorCode`                    |
| `URUN_TEXTS`, `mergeUrunTexts`, `UrunTexts`, `UrunTextOverrides`                | `PRODUCT_TEXTS`, `mergeProductTexts`, `ProductTexts`, `ProductTextOverrides`                  |
| `UrunEvent`, `UrunEventType`                                                    | `ProductEvent`, `ProductEventType`                                                            |
| `createUrunHizmeti`, `UrunHizmeti`, `UrunHizmetiOptions`                        | `createProductService`, `ProductService`, `ProductServiceOptions`                             |
| `URUN_TABLES`, `URUN_SCHEMA_V1_SQL`, `URUN_SCHEMA_STEPS`, `URUN_SCHEMA_VERSION` | `PRODUCT_TABLES`, `PRODUCT_SCHEMA_SQL`, `PRODUCT_SCHEMA_STEPS`, `PRODUCT_SCHEMA_VERSION` (1)  |
| `migrateUrunSchema`, `urunSchemaVersion`                                        | `migrateProductSchema`, `productSchemaVersion`                                                |
| `cari.contact`, `CONTACT_TYPE`, `ContactId`, `contactId`, `contact_type/_id`    | `party.account`, `ACCOUNT_TYPE`, `AccountId`, `accountId`, `account_type/_id`                 |
| `sort_key` (`turkishSortKey`)                                                   | `name_sort` (`@handijitcom/tr`'s `sortKeyTr`); tree, group list and product list sort one way |
| Three schema steps                                                              | One step                                                                                      |
| A group cycle is data's `DataError` `TREE_CYCLE`                                | `ProductError` `INVALID` on `parentId`                                                        |
| A change of a card's parts alone keeps its `version`                            | It moves the card's `version` (`parts_changes`); a stale card is refused                      |
| `products.list` with a query counts at most 5,000 cards                         | `total` is every card the query finds                                                         |
| `copyLegacyCatalog`, `planLegacyCatalogIds`, `legacyKeyId`, `turkishSortKey`    | Removed                                                                                       |
| Its own FTS writes; `searchText` with `foldText`                                | `@handijitcom/data`'s search index; `foldTurkish` (a mark outside U+0300–U+036F is removed)   |
| `fixedId("", key)` answers an id                                                | A `TypeError`, as data's `fixedId`                                                            |
| `fillText("{constructor}")` writes `Object`'s source                            | Only the values' own fields fill a mark                                                       |
| `ean13CheckDigit(869000000001)` is `NaN`; `isValidEan13(8690000000012)` throws  | A `TypeError`; `false`                                                                        |
| `combinationCount` counts a value ticked twice twice                            | Once, as `combinations` makes it                                                              |
| A service saved back from its own card as goods keeps no stock                  | It keeps stock                                                                                |
| `variants.pick(query, limit)` cuts the matches by name before ranking them      | The best matches are kept                                                                     |

From 1.0.0 to 2.0.0 (`@handijitcom/domain-custom-field` 1.0 names the host's columns in English):

| 1.0.0                                                     | 2.0.0                                                     |
| --------------------------------------------------------- | --------------------------------------------------------- |
| columns `ozel`, `ozel_search`; `PRODUCT_SCHEMA_VERSION` 1 | `custom_json`, `custom_search` (schema step 2); version 2 |
| `custom: { ozel, ozel_search }` in `ProductInput`         | `custom: { custom_json, custom_search }`                  |
| a card's `ozel`                                           | `customJson`                                              |
| a refused custom value names the field `ozel`             | `custom`                                                  |

From 2.1.0 to 2.2.0 (the service engine's `catalog.product` card): schema step 3 rebuilds
`product_product` (SQLite changes a CHECK only so) inside the migration's transaction. The rows
are copied aside with their rowids, the table is made again under its own name and the rows go
back, with `defer_foreign_keys` on, so other packages' `REFERENCES product_product`
(`@handijitcom/domain-stock`'s) never change and are checked at the commit; the table's indexes
and triggers, another package's too, are made again from their own SQL, and the search index is
untouched. A file where a reference to the card has an `ON DELETE` action is refused unchanged.

| 2.1.0                                             | 2.2.0                                                                  |
| ------------------------------------------------- | ---------------------------------------------------------------------- |
| `kind`: `stock`, `consumable`, `asset`, `service` | and `labor` (no stock, out of `variants.pick`, like a service)         |
| —                                                 | `supportDays` (`support_days`, whole days from 0, null for none)       |
| —                                                 | `qualityClass` (`quality_class`: `original`, `equivalent`, a sector's) |
| `PRODUCT_SCHEMA_VERSION` 2                        | 3                                                                      |

2.3.0 (step 4) adds `workType` (`work_type`), `workHours` (`work_hours`) and `components`
(`product_component`: `part_id`, `quantity` in `Qty4`, `sort`); `PRODUCT_SCHEMA_VERSION` 4.

## Bundle size

| File                | Raw       | Gzip     | Brotli   | Gzip budget |
| ------------------- | --------- | -------- | -------- | ----------- |
| `build/index.mjs`   | 27.44 kB  | 8.94 kB  | 7.89 kB  | 9.50 kB     |
| `build/sqlite.mjs`  | 164.70 kB | 37.87 kB | 31.34 kB | 39.50 kB    |
| `build/testing.mjs` | 1.71 kB   | 0.78 kB  | 0.66 kB  | 1.00 kB     |

| Entry       | ESM                 | CommonJS            | Types                                       |
| ----------- | ------------------- | ------------------- | ------------------------------------------- |
| `.`         | `build/index.mjs`   | `build/index.cjs`   | `build/index.d.mts`, `build/index.d.ts`     |
| `./sqlite`  | `build/sqlite.mjs`  | `build/sqlite.cjs`  | `build/sqlite.d.mts`, `build/sqlite.d.ts`   |
| `./testing` | `build/testing.mjs` | `build/testing.cjs` | `build/testing.d.mts`, `build/testing.d.ts` |

## TypeScript

Ids are `@handijitcom/data`'s branded `Id<"product.product">` and kin; scaled values `@handijitcom/decimal`'s
`Qty4`, `Price4`, `Pct2`. The other entries import the pure one by its published name, so a
program holds one `ProductError` class whichever entry threw.

## FAQ and troubleshooting

- **"Bu ürün kodu başka bir üründe kullanılıyor." for a code that differs in case.** Codes are
  unique by their folded key: "a1" and "A1", "IŞIK" and "ışık" are one code.
- **A save answers `VERSION_CONFLICT`.** The card (or a variant) changed since it was read; read it
  again and repeat the change.
- **A product a sync brought is not found by words.** The index is this installation's: the next
  write of the card indexes it, or `search.rebuild()` indexes every card.

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves the suppliers of
barcodes, product codes and learned supplier items. Call it from domain-party's hooks, inside the
merge's transaction; a merge refused later takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    service.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    service.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version. A supplier item
both accounts knew under one code stays as the kept account had it; the other is soft-deleted
(`merged` counts them).

## Contributing

```sh
npm install
npm run verify
```

`verify` runs lint (with Prettier), the architecture rules, type checks, the tests with 100 %
coverage, the build, the build checks (each entry imports only what its process can load, ES
modules and CommonJS export the same names), the size budget, publint, attw and the tarball smoke
test.

## Releasing

Add the version's section to `CHANGELOG.md`, raise the version in `package.json`, push to
`master`: the publish workflow verifies, publishes with provenance, tags `v<version>` and creates
the GitHub Release. A version already on npm is skipped.

## License

MIT © Han Dijit
