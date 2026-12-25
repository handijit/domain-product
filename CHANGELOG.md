# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [4.0.1] - 2026-12-25

### Fixed

- `productRecord` answers `find` for the name, the code and the shown barcode, by an index and as `uniqueKey`
  compares them. An import of an engine no longer reads every card to see whether a product is there already.

## [4.0.0] - 2026-12-24

### Changed

- **A card's VAT rate may be empty** (`vatRate: Pct2 | null`): a new line takes the card's rate, else
  its nearest group's, else the company's. A new card has none by default (it was %20); left out of a
  save, the card keeps its own. 0 % is a rate, not an empty one.
- **`createProductService` requires `companyRate`**: `() => Pct2 | null`, null for a program without VAT.
- `variants.get()` answers `product.vat` (`sale` and `purchase`) in place of `product.vatRate`.
  `barcodes.lookup` still answers `vatRate`, the resolved rate of the purpose asked.
- `PRODUCT_FIELDS.vat_rate` is optional and has no default.
- Schema step 7: `product_product.vat_rate` takes NULL. Every card keeps the rate it has.

### Added

- A group's `vatRate`, `purchaseVatRate` (another rate for buying) and `exemptionCode`. A removed
  group leaves its rate with its cards and sub-groups.
- `ProductDetail.vat`, the record row's `vat`, `service.vat.of(productId, purpose)` and
  `service.vat.resolve(card, purpose)`: the rate, its source (`card`, `group`, `company`, `none`) and
  the exemption reason of a 0 % one, the group's name. `vatText(vat)` reads it: `%1, Gıda grubundan`.
- `classRate`: the rate of cards an engine keeps outside the group tree (a restaurant's materials).
- `dropInheritedVatRates(db, sources)`: run once in the engine's own migration, it empties the rate of
  the cards that would have the same one without it. A 20 % card in a 1 % group keeps its rate, and so
  does a card with an exemption reason.

### Fixed

- A search reads the product codes from their index: it read every card for an exact code.

## [3.6.0] - 2026-12-23

### Added

- `unitCodeOf(symbol)`: GİB's unit code of a card's unit for an e-document's line. The boxes, packets and
  cartons GİB's list does not have are pieces (`C62`).

## [3.5.1] - 2026-12-22

### Changed

- The search index deletes through data's `deleteFromSearchIndex`; the package's own copy of that
  guard and its temporary table are gone.
- Requires @handijitcom/data ^2.15.0.

## [3.5.0] - 2026-12-22

### Added

- `variants.setSalePrice(id, price)` and the event `product.variant.priced`: a raise of thousands of
  products writes each price alone. Saving the whole card for it took more than twice as long.

## [3.4.1] - 2026-12-22

### Fixed

- `products.nextCode({ prefix })` read every card's code: 18 ms a new card in a file of 50,000, so an import
  slowed with its own length. Schema version 6: it steps through an index, however many cards there are.

## [3.4.0] - 2026-12-22

A removed card and a removed price list can be brought back.

### Added

- `products.restore(ids)`: the cards with the variants, units, barcodes, codes, marks and supplier
  codes that went with them. A card whose code, a stock code, a PLU or a barcode is another card's
  by now is skipped with a sentence saying which. A group removed meanwhile leaves the card without
  one; a unit removed meanwhile and a supplier's code given to another card stay away.
- `priceLists.restore(id)`: the list with the lines that went with it, while its name is free.
- `productRecord`: `restore`, the channel engine-kit's list offers after a removal, and
  `extra.restore` for what an engine keeps beside a card.

### Changed

- Removing a card or a price list writes the card or the list first and its parts after. One an
  earlier version removed cannot be brought back whole and is refused with that sentence.

## [3.3.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves the suppliers of
  barcodes, product codes and learned supplier items inside the merge's transaction
  (`SubjectMover`, `SubjectMove`). A supplier item both accounts knew under one code stays as the
  kept account had it; the other is soft-deleted (`merged` counts them).

## [3.2.0] - 2026-12-22

A till's scale labels and the marks a program puts on cards.

### Added

- `barcodes.resolve(code, purpose?)`: what `lookup` finds, else a scale label by its rule and the
  variant's PLU, with the weight in the product's base unit or the price in kuruş (`label`).
- `barcodes.rules` (`list`, `save`, `remove`): the rules of a shop's scale labels
  (`product_barcode_rule`): prefix, PLU and value digits, decimals, weight or price.
- `scalePlu` on a variant: a whole number from 1, unique among live variants; left out of a save,
  kept.
- `flags` on a card, `products.flags(id)` and `products.list({ flag })`: names of
  `createProductService`'s `flags` option (`product_flag`).
- `readScaleLabel(code, rules)`, `BARCODE_RULE_MEASURES`, `MAX_SCALE_PLU`.
- Schema step 5 (`PRODUCT_SCHEMA_VERSION` 5): the PLU column and the two tables; stored rows are
  untouched.

## [3.1.0] - 2026-12-22

The product card as an engine's record, moved from the service engine so that every engine's
`catalog.product` and services share it.

### Added

- `/sqlite` `productRecord(context, service, options)`: the card as `@handijitcom/engine-kit`'s
  `RecordService` (`list`, `get`, `save`, `remove`, `undoInsert`): one variant's prices and
  barcode, codes made after a prefix (`P-000124`), the service way (`kinds: ["service"]`: a price
  with VAT, the kind of work, the hours, the parts), the `onHand` gate and the engine's own fields
  (`extra`). engine-kit is not a dependency.
- `PRODUCT_FIELDS`, `PRODUCT_SORT_FIELDS`: the record's fields for `defineRecord`.
- `replaceFirstCode(codes, kind, code)`, and `replaces` on a barcode and a product code of a save:
  a changed code keeps the place of the one it replaces.
- `products.nextCode({ prefix, width? })`: the next code of a series by prefix, after the highest
  number a card has or had. Without an argument it is the `U` series, as before.
- `products.list`: `sort: "price"`; `kind` and `groupId` take a list too.
- `PRODUCT_TEXTS.products.changed`.

### Fixed

- Barcodes added in one save keep the order they were given in (they came by their code).
- In what moved from the engine: a save no longer resets what the form does not show (a passive
  card came back active; its description, shelf life, issue rule and weight were emptied); a
  removal the stock ledger refuses is answered as refused; a list follows its order and a filter
  of several kinds; a changed first barcode or code stays first; a unit of the file's own is
  accepted; a lower-case `p-000124` no longer blocks the next code; refusals name the record's
  fields.

## [3.0.0] - 2026-12-19

### Removed

- **Breaking:** `products.countActive()`. It counted the active cards for a trial limit; the
  license-key model (D43) has no trial and no limits.

## [2.3.0] - 2026-12-18

The owner's brief of 18 Dec 2026 (O13, oto servis Hizmetler): a service card's kind of work, its
hours and the parts it brings along.

### Added

- `workType` (up to 64 characters) and `workHours` (whole hours 1 to 999) on a card; left out of
  a save, the card keeps its own.
- `components`: the parts a card brings along (`ProductComponent`: a live goods card and its
  quantity above 0, each once, not the card itself), in order, in the new `product_component`
  table; left out of a save, kept; empty, cleared.
- Schema step 4 (`PRODUCT_SCHEMA_VERSION` 4): the two columns and the table.

## [2.2.0] - 2026-12-13

The service engine's `catalog.product` card (engine-service-and-work-order §6): labour beside
the other kinds, the support period in days (the delivery receipt prints it) and the part
quality class. A new schema step (ORTAK §8).

### Added

- `labor` in `PRODUCT_KINDS`: like a service it keeps no stock (`trackStock` is always false,
  true is refused with `products.laborStock`) and `variants.pick` leaves it out.
  `STOCKLESS_KINDS` (`service`, `labor`) names the kinds that never keep stock.
- `supportDays` on the card (`support_days`, whole days from 0, null for none;
  `products.supportDaysInvalid`) and `qualityClass` (`quality_class`; `PART_QUALITY_CLASSES`
  `original`, `equivalent`, plus a sector package's through `createProductService`'s
  `qualityClasses`; no CHECK). Left out of a save, the card keeps its own; null clears.
  `PRODUCT_TABLES` declares both columns.
- **Schema step 3** rebuilds `product_product` for the new kind's CHECK and the two columns
  inside the migration's transaction: ids, versions, rowids, every column, the indexes and
  triggers (another package's too), the search index and the other tables' references stay as
  they were; a file where a reference to the card has an `ON DELETE` action is refused
  unchanged. `PRODUCT_SCHEMA_VERSION` is 3 and `PRODUCT_MODULE.steps` has three steps.

### Changed

- The `/sqlite` entry's gzip budget is 33 kB (32 kB before): step 3 and the new fields take it
  to about 32.5 kB.

## [2.1.0] - 2026-12-13

### Added

- `PRODUCT_MODULE` from `/sqlite`: the module (`product`) for `@handijitcom/engine-kit`'s migration
  chain, so an engine declares it without an adapter.

## [2.0.1] - 2026-12-12

### Fixed

- The search index made its temporary `product_rowid_reset` table once and then trusted it: a save undone
  after its words were indexed (a refused save, a hook that threw) took the table with it, and
  every later save failed with "no such table". The table is now made on every index write.

## [2.0.0] - 2026-12-12

`@handijitcom/domain-custom-field` 1.0 names the host's two custom field columns in English
(`custom_json`, `custom_search`; PAKETLER §5.4). The card follows it with a new schema step
(ORTAK §8: after 1.0 every schema change is a new step).

### Changed

- **Schema step 2** renames `product_product.ozel` to `custom_json` and `ozel_search` to
  `custom_search` in place (`ALTER TABLE … RENAME COLUMN`): values, versions and the search
  index stay as they were. `PRODUCT_SCHEMA_VERSION` is 2; `PRODUCT_SCHEMA_SQL` stays step 1.
- `ProductInput.custom` is `{ custom_json, custom_search }` (what `customValuesPatch` of
  `@handijitcom/domain-custom-field` 1.0 gives), a card's `ozel` is `customJson`, and a refused
  custom value names the field `custom`. `PRODUCT_TABLES` declares the new columns and searches
  `custom_search`.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/domain-product` 0.2.0,
unpublished and used by no program, so the owner's decisions of 12 December 2026 are taken
here instead of in a later major: English names and the data contract's polymorphic type, the
contract's sort column, one schema step, and no move of Stok Takip 1.x's catalog. The three
entries are the same (`@handijitcom/domain-product`, `/sqlite`, `/testing`). An archive build and
this one were run side by side on 138,026 random calls of the pure functions and 300 random
scenario scripts of 200 service calls each on SQLite (60,000 calls, names mapped); they differ
only where listed below. [The README's migration table](./README.md#migrating-from-handijitdomain-product)
lists each change.

### Changed

- **Renamed** to `@handijitcom/domain-product`; the entries import each other by the new name.
- **English names** (data contract §2): `UrunError` → `ProductError` (its `name` too),
  `UrunErrorCode` → `ProductErrorCode`, `isUrunError` → `isProductError`, `reviveUrunError` →
  `reviveProductError`, `URUN_TEXTS` → `PRODUCT_TEXTS`, `UrunTexts` → `ProductTexts`,
  `UrunTextOverrides` → `ProductTextOverrides`, `mergeUrunTexts` → `mergeProductTexts`,
  `UrunEvent` → `ProductEvent`, `UrunEventType` → `ProductEventType`, `createUrunHizmeti` →
  `createProductService`, `UrunHizmeti` → `ProductService`, `UrunHizmetiOptions` →
  `ProductServiceOptions`, `URUN_TABLES` → `PRODUCT_TABLES`, `URUN_SCHEMA_V1_SQL` →
  `PRODUCT_SCHEMA_SQL`, `URUN_SCHEMA_STEPS` → `PRODUCT_SCHEMA_STEPS`, `URUN_SCHEMA_VERSION` →
  `PRODUCT_SCHEMA_VERSION`, `migrateUrunSchema` → `migrateProductSchema`, `urunSchemaVersion` →
  `productSchemaVersion`. The sentences a user reads stay Turkish.
- **The polymorphic type of a supplier or account is `party.account`** (was `cari.contact`):
  `CONTACT_TYPE` → `ACCOUNT_TYPE`, `ContactId` → `AccountId` (`Id<"party.account">`), the CHECK
  constraints of `supplier_type` and `account_type`, a product code's `contact_type` /
  `contact_id` columns → `account_type` / `account_id`, and `contactId` → `accountId` in
  `ProductCode`, `ProductCodeInput`, `codes.save` and `codes.find`.
- **The sort column is `name_sort`** (data contract §6; was `sort_key`) on products, groups and
  price lists, filled with `@handijitcom/tr`'s `sortKeyTr` (its binary order is `compareTr`'s).
  The tree, the group list (whole paths by the same key) and the product list sort one way.
- **One schema step** (`PRODUCT_SCHEMA_VERSION` 1, was 3): the tables, the card's taxes and
  price terms, the price lists and the shipped rows in one step; no file was made before.
- **A group cycle is `ProductError` `INVALID`** on `parentId` (was data's `DataError`
  `TREE_CYCLE`): every refusal of the service is a `ProductError` with a data contract §10 code
  (`INVALID`, `NOT_FOUND`, `CONFLICT`); data's own store refusals (`VERSION_CONFLICT`, `DELETED`,
  `NOT_FOUND`) pass through as `DataError`.
- **The full-text index is `@handijitcom/data`'s** (`searchIndexTableSql`, `createSearchIndex`):
  the same table and the same folded words; the sqlite entry imports `@handijitcom/data/node`.
- **Peers**: `@handijitcom/data` ^2.0.0 (was `@handijit/data` ^0.9.0), `@handijitcom/decimal`
  ^1.0.0 (was ^0.1.1) and `@handijitcom/tr` ^1.1.0 (was ^1.3.0).
- **No field encryption** (data 2.0, owner's decision D32): the module never declared a sensitive
  column; its table definitions no longer carry data's `sensitiveColumns` field.
- **Turkish folding** of the card's search text comes from data 2.0's `searchText`
  (`foldTurkish`): Turkish and Latin text fold as before; a combining mark outside
  U+0300–U+036F is now removed instead of splitting a word.
- `fixedId` is `@handijitcom/data`'s (the same ids); it refuses an empty entity with a
  `TypeError`.
- The tooling comes from `@handijitcom/config`; `verify` adds a build check and the tarball smoke
  test installs the peers from npm.

### Fixed

- A write that changed only a card's parts (its variants, units, barcodes or codes, by
  `products.save`, `codes.save`, `codes.remove`, `barcodes.link` or `barcodes.unlink`) left the
  card's `version` as it was, so a save of a card read before it went through and dropped the
  other user's variant, barcode or code. Such a write now moves the card's version (a new
  `parts_changes` column counts them) and the stale save is refused with `VERSION_CONFLICT`.
- `products.list` with a query counted and paged at most 5,000 cards (the search's limit), so
  `total` was wrong for a broad query; the query is now a condition in the list's own SQL, and
  `total` is every card it finds.
- `fillText` filled a mark named after an `Object` member (`{constructor}`) with that member's
  source; only the values' own fields fill a mark now.
- `ean13CheckDigit` answered `NaN` for twelve digits given as a number, `isValidEan13` threw a
  bare `TypeError` for thirteen, and `internalEan13` refused a numeric prefix with another
  function's sentence.
- `combinationCount` counted a value ticked twice twice, unlike `combinations`.
- A service saved back from its own card as goods kept no stock; it keeps stock now.
- `variants.pick` cut the matches by name before it ranked them, so with a limit the best match
  could be left out.
- `internalEan13`'s documented example gave the wrong check digit (`2900000000018` for 1).

### Removed

- **The move of Stok Takip 1.x's catalog** (owner's decision: no 1.x user):
  `copyLegacyCatalog`, `planLegacyCatalogIds`, `legacyKeyId`, their types (`LegacyOrigin`,
  `LegacyIdPlan`, `LegacyCatalogReport`, `LegacySource`, `LegacyCatalogOptions`) and their
  `product.legacy_*` journal events.
- `turkishSortKey`: `@handijitcom/tr`'s `sortKeyTr` fills the sort columns.
- The `contract` step (`@handijit/program-tools`) and its sample database; the data contract's
  checks are the package's own unit tests.
- Tests of features 0.2.0 never had (an axis limit, number prefixes, shipped axes as an engine
  step, `PRODUCT_MODULE`).
- Code no input could reach: a hand-written copy of data's id formula and FTS writes, and
  `pick`'s re-sort in JavaScript.

## [0.2.0] - 2026-11-14

The catalog's English prefix (PAKET_ADLARI 2.1 §3.3), the two lists a sector package extends, and
the move of 1.x's catalog kept on the file's clock. No program or file uses 0.1.x (Stok Takip
Programı 1.0 keeps its own v21 tables), so schema version 1 is written with the new names and
no migration from `urun_` exists.

### Changed

- **BREAKING: the prefix is `product_`.** Every table (`urun_product` → `product_product`,
  `urun_variant` → `product_variant`, `urun_price_list` → `product_price_list`, …), every index,
  the full-text index (`product_product_fts`, `product_search_row`) and the schema record
  (`urun_schema` → `product_schema`, `migrateModule` name `product`).
- **BREAKING: every stored value that carries the short name** (§3.3.3): the ids' brands
  (`Id<"urun.product">` → `Id<"product.product">`, …), the events (`urun.product.saved` →
  `product.product.saved`, `urun.variant.saved`, `urun.product.removing`, … the same way), the
  series keys (`urun.product` → `product.product`, `urun.internal_barcode` →
  `product.internal_barcode`), the move's journal events (`product.legacy_orphan`,
  `product.legacy_renamed`) and the fixed-id seed (`SHA-256("product.<entity>|<key>")`): the
  shipped units' and axes' ids change, allowed only before the first publish.
- **BREAKING: `copyLegacyCatalog` and `planLegacyCatalogIds` read the 1.x tables as
  `v21_<name>` by default.** 1.x's `product_unit`, `product_group`, `product_axis` and
  `product_code` now stand where the module's tables go, so the program's v22 migration moves
  every 1.x table aside first (§3.3.4). The new `source` option (`{ schema?, prefix? }`) reads
  them elsewhere, such as an attached 1.x file (`{ schema: "v21", prefix: "" }`); the report,
  the journal and `data_legacy_map` keep the 1.x names.

### Added

- **A sector package's product code kinds and serial formats** (motor §4.13):
  `createUrunHizmeti`'s `codeKinds` and `serialFormats` add names to `PRODUCT_CODE_KINDS` and
  `SERIAL_FORMATS`. `product_product_code.kind` and `product_product.serial_format` have no
  CHECK any more; the service checks every write against the built-in list plus the additions.
  `ProductCodeKind` and `SerialFormat` take any string beside the built-in ones.
- **`LegacyCatalogReport.ahead`**: the instants 1.x dated past the move. Types
  `LegacyCatalogOptions` and `LegacySource`.

### Fixed

- **The move of 1.x's catalog dated rows past the file's clock** (`@handijit/domain-stock`'s
  backlog). A 1.x file dated ahead as a whole (a computer clock set ahead since 1.x was
  installed, put right before the move) wrote units, groups, axes, axis values, products,
  variants, product units, barcodes, supplier items, unit codes and a removed shipped value past
  the move: the card's lists put rows written later before them and a later edit's `updated_at`
  ran backwards. Each such instant is now written at the move, listed and journaled
  (`product.legacy_ahead`); product axes and product codes take their product's; a closing
  `product.legacy_copied` journal entry keeps the next write after them.

## [0.1.1] - 2026-11-14

What the bookkeeping engine's contract asks of the card (`engine-bookkeeping-and-finance`
SOZLESME §3.3, §4 `catalog.product` and `catalog.priceList`, §5 `catalog.resolvePrice`, §7.3).
Every addition is backward compatible: a save that leaves the new fields out keeps the card's
own, and schema version 3 only adds columns and tables.

### Added

- **Price lists** (`urun_price_list`, `urun_price_list_line`; schema version 3):
  `priceLists.list({ query?, activeOn? })`, `get`, `save` (name unique among live lists,
  ISO 4217 currency fixed once the list has lines, VAT basis, first and last day), `remove`
  (with its lines), `lines(listId, { productId? })`, `saveLine` (price `Price4` per base unit,
  least quantity `Qty4`, discount `Pct2` 0 to %100, the line's own days; one product and least
  quantity never share a day on a list), `removeLine`.
- **A line's price**: `priceLists.resolve(input)` (`productId`, `variantId?`, `priceListId?`,
  `accountPriceListId?`, `accountDiscountRate?`, `date`, `quantity`) tries the document's list, the
  account's list, then the card's sale price, and answers the price, its currency and VAT basis,
  the discounts in order (the line's, then the account's; `@handijit/domain-tax`'s
  `discountRates`), the source, the list, the line and its least quantity. The account's list
  and discount come from the caller (`@handijit/domain-party` is not a dependency).
- **The card's taxes and price terms** on `ProductDetail` and `ProductInput`:
  `priceIncludesVat`, `currency`, `trackStock` (never for a service; schema version 3 clears it
  for the services there are), `otv` (`@handijit/domain-tax`'s `OtvInput` shape, GİB's
  four-digit list code), `withholdingCode`, `exemptionCode` (GİB's three-digit codes) and
  `withholdingTaxRate` (stopaj). Each one left out of a save keeps the card's own.
- Types: `PriceListId`, `PriceListLineId`, `PriceList`, `PriceListLine`, `PriceResolution`,
  `PriceSource`, `ProductOtv`, `PriceListInput`, `PriceListListInput`, `PriceListLineInput`,
  `PriceResolveInput`; `PriceListsPart` from `/sqlite`.

### Changed

- **Size budget** of `build/sqlite.mjs` raised from 32 kB to 38 kB gzip: measured 30.21 kB
  before and 36.26 kB after this release (the price lists, their resolution and the card's
  terms, with their comments, in the unminified bundle); the pure entry stays in its 8.5 kB
  (8.14 kB).
- **Renamed** from `@handijit/domain-urun` to `@handijit/domain-product` (English package names, PAKET_ADLARI 2.1). The code is the same: install `@handijit/domain-product` and change the imports.

## [0.1.0] - 2026-11-12

The product card, extracted from Stok Takip Programı 1.0's engine (stock extraction Ö2).

### Added

- Tables on the data contract (`URUN_TABLES`, `migrateUrunSchema`): units, the group tree, variant
  axes and values, products, product axes, variants, product units, barcodes, product codes,
  supplier items, unit codes, and a contentless FTS5 index keyed by an explicit integer key.
- The shipped units (17) and axes (4, with Beden's and Renk's 14 values) on fixed ids, the same in
  every file.
- `createUrunHizmeti`: units, groups (a tree on `@handijit/data`'s `createTree` and `buildTree`,
  siblings by a Turkish `sort_key`, `move`, a cycle refused with `TREE_CYCLE`), axes (the whole
  list or one value with `saveValue`), products (the whole card in one write, keyset lists, bulk
  status and removal, the next free code), variants, barcodes (lookup with the default purchase
  and sale unit, link, unlink, internal EAN-13), product codes (one at a time: `list`, `save`,
  `remove`, `find`), supplier items, unit codes, conversions (`Qty4`, half away from zero) and
  search; in-transaction events with `refuse` for the stock ledger, named as stock extraction
  §5.1 names them (`urun.product.removing`, `urun.variant.removing`, `urun.product.saved`,
  `urun.variant.saved`, …).
- `variants.setPurchasePrice(variantId, price)`: a goods receipt leaves its last purchase price
  (before VAT, per base unit) on the card through the card's own store, journaled, so the stock
  and sales engine never writes the card's table (stock extraction §5, Ö4). An equal price writes
  nothing.
- A variant replaced in one save by a new one with its stock code: the dropped variant goes
  first, so the save succeeds (1.0 failed with SQLite's raw UNIQUE error). Likewise a new variant
  taking the stock code a kept variant changes away from in the same save, in any order (1.0
  failed there too), and a new axis value taking the old name of a kept value being renamed.
- `copyLegacyCatalog` and `planLegacyCatalogIds`: Stok Takip 1.x's catalog with deterministic
  ids (`@handijit/data`'s `legacyId`; natural keys at offset 0), scales converted, case
  collisions renamed and orphans reported.
- Pure rules: EAN-13, the variant grid and combinations, the Turkish sort key, the sentences.
- `/testing`: `productInput`, `createEventLog`.
- Size budgets (gzip): 8.5 kB for the pure entry, 32 kB for `/sqlite`, 1 kB for `/testing`.

[2.2.0]: https://github.com/handijit/domain-product/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/handijit/domain-product/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/handijit/domain-product/releases/tag/v2.0.1
[2.0.0]: https://github.com/handijit/domain-product/releases/tag/v2.0.0
[1.0.0]: https://github.com/handijit/domain-product/releases/tag/v1.0.0
[0.2.0]: https://github.com/handijit/domain-product/releases/tag/v0.2.0
[0.1.1]: https://github.com/handijit/domain-product/releases/tag/v0.1.1
[0.1.0]: https://github.com/handijit/domain-product/releases/tag/v0.1.0
