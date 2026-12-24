import { uniqueKey } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { mulDiv } from "@handijitcom/decimal";
import type { Price4, Qty4 } from "@handijitcom/decimal";

import {
  BARCODE_KINDS,
  BASE_FACTOR,
  ACCOUNT_TYPE,
  fillText,
  INTERNAL_BARCODE_SERIES,
  internalEan13,
  STOCKLESS_KINDS,
  SUPPLIER_ITEM_KINDS,
} from "@handijitcom/domain-product";
import type {
  AccountId,
  ExpiryKind,
  GroupId,
  LinkBarcodeInput,
  LookupResult,
  ProductCodeKind,
  ProductId,
  ProductKind,
  ProductUnitId,
  ProductVat,
  Status,
  SupplierItemInput,
  SupplierItemKind,
  SupplierItemMatch,
  TrackingKind,
  UnitId,
  Variant,
  VariantId,
  VariantPick,
} from "@handijitcom/domain-product";

import type { Internals } from "./context";
import { toVariant } from "./products";
import type { ProductsPart } from "./products";
import { vatOfRow } from "./vat";
import type { ProductSearch } from "./search";

/** The kinds a line picker leaves out, as an SQL list (`'service', 'labor'`). */
const STOCKLESS_SQL = STOCKLESS_KINDS.map((kind) => `'${kind}'`).join(", ");

/** Where a scanned or typed code is looked for: the barcodes, the stock codes, the product codes. */
const CODE_SQL = `SELECT variant_id, product_unit_id, 'barcode' AS matched_by, 1 AS rank FROM product_barcode
    WHERE code_key = ?1 AND deleted_at IS NULL
  UNION ALL SELECT id, NULL, 'sku', 2 FROM product_variant WHERE sku_key = ?1 AND deleted_at IS NULL
  UNION ALL SELECT (SELECT id FROM product_variant WHERE product_id = p2.id AND deleted_at IS NULL
                     ORDER BY sort, created_at, id LIMIT 1), NULL, 'code', 3
    FROM product_product p2 WHERE code_key = ?1 AND deleted_at IS NULL`;

/** The same row for a variant itself: a barcode of a scale named it. */
const VARIANT_SQL =
  "SELECT id AS variant_id, NULL AS product_unit_id, 'barcode' AS matched_by, 1 AS rank FROM product_variant WHERE id = ?1";

/** A variant with what a document line needs of its product. */
type VariantInfo = Variant & {
  productId: ProductId;
  product: {
    code: string;
    name: string;
    kind: ProductKind;
    baseUnitId: UnitId;
    tracking: TrackingKind;
    expiryKind: ExpiryKind;
    /** The rates a new line takes, and where each comes from. */
    vat: { sale: ProductVat; purchase: ProductVat };
    status: Status;
  };
};

/** Lookups, barcodes, codes, supplier items, unit codes, conversions and variants. */
type LookupsPart = {
  readonly lookup: (
    code: string,
    purpose?: "purchase" | "sale"
  ) => LookupResult;
  /** What `lookup` answers for a variant itself (a scale label's PLU), in its base unit. */
  readonly ofVariant: (variantId: VariantId) => LookupResult;
  readonly link: (input: LinkBarcodeInput) => VariantId;
  readonly unlink: (code: string) => boolean;
  readonly generateInternal: () => string;
  readonly findCode: (
    code: string,
    options?: { kind?: ProductCodeKind; accountId?: AccountId | null }
  ) => {
    productId: ProductId;
    variantId: VariantId | null;
    kind: ProductCodeKind;
  }[];
  readonly matchSupplierItem: (
    supplierId: AccountId | null,
    kind: SupplierItemKind,
    code: string
  ) => SupplierItemMatch | null;
  readonly rememberSupplierItem: (input: SupplierItemInput) => void;
  readonly resolveUnitAlias: (unitCode: string) => UnitId | null;
  readonly rememberUnitAlias: (unitCode: string, unitId: UnitId) => void;
  readonly listUnitAliases: () => { unitCode: string; unitId: UnitId }[];
  readonly toBase: (
    quantity: Qty4,
    productUnitId: ProductUnitId | null
  ) => Qty4;
  readonly fromBase: (
    quantity: Qty4,
    productUnitId: ProductUnitId | null
  ) => Qty4;
  readonly getVariant: (variantId: VariantId) => VariantInfo | null;
  readonly setPurchasePrice: (variantId: VariantId, price: Price4) => boolean;
  /** Gives a variant another sale price without writing the rest of its card. */
  readonly setSalePrice: (variantId: VariantId, price: Price4) => boolean;
  readonly listVariants: (productId: ProductId) => Variant[];
  readonly pick: (query: string, limit?: number) => VariantPick[];
};

const createLookups = (
  x: Internals,
  search: ProductSearch,
  products: ProductsPart
): LookupsPart => {
  const { texts, stores } = x;
  const tb = texts.barcodes;
  const ta = texts.aliases;

  // ----------------------------------------------------------------------------- lookup ---

  /**
   * Finds a scanned or typed code: a barcode first, then a stock code, then a product code (its
   * first variant). `purpose` names the line it is for: a stock or product code (typed or
   * picked, so it names no unit) takes the product's default purchase or sale unit; a barcode
   * always keeps its own unit.
   */
  const lookup = (
    code: string,
    purpose?: "purchase" | "sale"
  ): LookupResult => {
    if (typeof code !== "string")
      throw new TypeError("barcodes.lookup: code must be a string");
    const trimmed = code.trim();
    const key = uniqueKey(trimmed);
    if (key === "") return { found: false, code: trimmed };
    return find(CODE_SQL, key, trimmed, purpose);
  };

  const ofVariant = (variantId: VariantId): LookupResult =>
    find(VARIANT_SQL, variantId, "", undefined);

  const find = (
    source: string,
    key: string,
    code: string,
    purpose: "purchase" | "sale" | undefined
  ): LookupResult => {
    const row = x.get<{
      matched_by: "barcode" | "sku" | "code";
      variant_id: string;
      product_id: string;
      code: string;
      name: string;
      label: string;
      sku: string;
      product_unit_id: string | null;
      unit_symbol: string | null;
      factor: number | null;
      base_symbol: string;
      base_decimals: number;
      kind: ProductKind;
      tracking: TrackingKind;
      expiry_kind: ExpiryKind;
      purchase_price: number | null;
      sale_price: number | null;
      vat_rate: number | null;
      group_id: GroupId | null;
      exemption_code: string | null;
    }>(
      `SELECT b.matched_by, v.id AS variant_id, p.id AS product_id, p.code, p.name, v.label, v.sku,
              b.product_unit_id, pu_unit.symbol AS unit_symbol, pu.factor, bu.symbol AS base_symbol,
              bu.decimals AS base_decimals, p.kind, p.tracking, p.expiry_kind, v.purchase_price,
              v.sale_price, p.vat_rate, p.group_id, p.exemption_code
       FROM (${source}) b
       JOIN product_variant v ON v.id = b.variant_id AND v.deleted_at IS NULL
       JOIN product_product p ON p.id = v.product_id AND p.deleted_at IS NULL
       JOIN product_unit bu ON bu.id = p.base_unit_id
       LEFT JOIN product_product_unit pu ON pu.id = b.product_unit_id
       LEFT JOIN product_unit pu_unit ON pu_unit.id = pu.unit_id
       ORDER BY b.rank LIMIT 1`,
      key
    );
    if (row === undefined) return { found: false, code };
    const fallback =
      purpose === undefined || row.matched_by === "barcode"
        ? undefined
        : x.get<{ id: string; symbol: string; factor: number }>(
            `SELECT pu.id, u.symbol, pu.factor FROM product_product_unit pu JOIN product_unit u ON u.id = pu.unit_id
             WHERE pu.product_id = ? AND pu.deleted_at IS NULL
               AND ${purpose === "purchase" ? "pu.is_purchase_default" : "pu.is_sale_default"} = 1
             ORDER BY pu.factor, pu.created_at LIMIT 1`,
            row.product_id
          );
    return {
      found: true,
      matchedBy: row.matched_by,
      variantId: row.variant_id,
      productId: row.product_id,
      code: row.code,
      name: row.name,
      variantLabel: row.label,
      sku: row.sku,
      productUnitId: fallback?.id ?? row.product_unit_id,
      unitSymbol: fallback?.symbol ?? row.unit_symbol ?? row.base_symbol,
      factor: (fallback?.factor ?? row.factor ?? BASE_FACTOR) as Qty4,
      baseUnitSymbol: row.base_symbol,
      baseDecimals: row.base_decimals,
      kind: row.kind,
      tracking: row.tracking,
      expiryKind: row.expiry_kind,
      purchasePrice: row.purchase_price as Price4 | null,
      salePrice: row.sale_price as Price4 | null,
      vatRate: vatOfRow(x.vat, row.product_id, row)[purpose ?? "sale"].rate,
    };
  };

  const variantOf = (variantId: string) =>
    x.get<{ product_id: string; base_unit_id: string }>(
      `SELECT v.product_id, p.base_unit_id FROM product_variant v JOIN product_product p ON p.id = v.product_id
       WHERE v.id = ? AND v.deleted_at IS NULL AND p.deleted_at IS NULL`,
      variantId
    );

  /** The product unit of a unit on a product: null for the base unit; undefined when it has none. */
  const productUnitFor = (
    productId: string,
    baseUnitId: string,
    unitId: string | null
  ): string | null | undefined =>
    unitId === null || unitId === baseUnitId
      ? null
      : x.get<{ id: string }>(
          "SELECT id FROM product_product_unit WHERE product_id = ? AND unit_id = ? AND deleted_at IS NULL",
          productId,
          unitId
        )?.id;

  /**
   * Links a code that matched nothing to a variant (an unknown barcode is scanned,
   * the screen offers to link it, the second scan finds the product). `unitId` is the unit the
   * code stands for: the base unit (or null) or one of the product's units (a carton barcode).
   */
  const link = (input: LinkBarcodeInput): VariantId =>
    x.data.transaction(() => {
      if (typeof input.code !== "string")
        throw new TypeError("barcodes.link: code must be a string");
      const code = input.code.trim().replace(/\s+/g, "");
      const kind = input.kind ?? "manufacturer";
      if (!(BARCODE_KINDS as readonly string[]).includes(kind))
        throw new TypeError(`barcodes.link: unknown kind ${String(kind)}`);
      if (code === "") x.fail("INVALID", tb.required, "code");
      if (code.length > 64) x.fail("INVALID", tb.tooLong, "code");
      const variant = variantOf(input.variantId);
      if (variant === undefined) return x.fail("NOT_FOUND", tb.variantNotFound);
      const taken = lookup(code);
      if (taken.found)
        x.fail(
          "CONFLICT",
          fillText(tb.linkTaken, {
            code,
            name: taken.name,
            what:
              taken.matchedBy === "barcode"
                ? tb.linkWhatBarcode
                : tb.linkWhatCode,
          }),
          "code"
        );
      const productUnitId = productUnitFor(
        variant.product_id,
        variant.base_unit_id,
        input.unitId
      );
      if (productUnitId === undefined) x.fail("INVALID", tb.linkUnit, "unitId");
      stores.barcode.insert({
        code,
        code_key: uniqueKey(code),
        variant_id: input.variantId,
        product_unit_id: productUnitId ?? null,
        kind,
      });
      x.touch(variant.product_id);
      search.index(variant.product_id);
      x.emit({
        type: "product.barcode.linked",
        productId: variant.product_id,
        variantId: input.variantId,
        code,
      });
      return input.variantId;
    });

  /** Takes a barcode off its variant; false when no live barcode has that code. */
  const unlink = (code: string): boolean =>
    x.data.transaction(() => {
      const row = x.get<{ id: string; version: number; product_id: string }>(
        `SELECT b.id, b.version, v.product_id FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
         WHERE b.code_key = ? AND b.deleted_at IS NULL`,
        uniqueKey(String(code))
      );
      if (row === undefined) return false;
      stores.barcode.remove(row.id, row.version);
      x.touch(row.product_id);
      search.index(row.product_id);
      return true;
    });

  /** A new internal EAN-13 (prefix 2900000, GS1's in-store range) no live barcode has. */
  const generateInternal = (): string =>
    x.data.transaction(() => {
      for (;;) {
        const { value } = x.sequences.next(INTERNAL_BARCODE_SERIES.key, {
          node: false,
        });
        const code = internalEan13(INTERNAL_BARCODE_SERIES.prefix, value);
        if (
          x.get(
            "SELECT 1 AS taken FROM product_barcode WHERE code_key = ? AND deleted_at IS NULL",
            code
          ) === undefined
        )
          return code;
      }
    });

  // ------------------------------------------------------------------------------ codes ---

  /**
   * The products a code of theirs names (`product_product_code`, folded exact match), newest card
   * last; `kind` and `accountId` narrow it (a supplier's code given by that supplier or by
   * every supplier).
   */
  const findCode = (
    code: string,
    options: { kind?: ProductCodeKind; accountId?: AccountId | null } = {}
  ): {
    productId: ProductId;
    variantId: VariantId | null;
    kind: ProductCodeKind;
  }[] => {
    const where = [
      "c.code_key = ?",
      "c.deleted_at IS NULL",
      "p.deleted_at IS NULL",
    ];
    const params: SqlValue[] = [uniqueKey(String(code))];
    if (options.kind !== undefined) {
      where.push("c.kind = ?");
      params.push(options.kind);
    }
    if (options.accountId !== undefined) {
      where.push("(c.account_id IS NULL OR c.account_id IS ?)");
      params.push(options.accountId);
    }
    return x
      .all<{
        product_id: string;
        kind: ProductCodeKind;
        variant_id: string | null;
      }>(
        `SELECT c.product_id, c.kind,
                (SELECT v.id FROM product_variant v WHERE v.product_id = c.product_id AND v.deleted_at IS NULL
                  ORDER BY v.sort, v.created_at, v.id LIMIT 1) AS variant_id
         FROM product_product_code c JOIN product_product p ON p.id = c.product_id
         WHERE ${where.join(" AND ")} ORDER BY p.created_at, p.id, c.created_at`,
        ...params
      )
      .map((row) => ({
        productId: row.product_id,
        variantId: row.variant_id,
        kind: row.kind,
      }));
  };

  // --------------------------------------------------------------------- supplier items ---

  const checkKind = (kind: unknown): SupplierItemKind => {
    if (!(SUPPLIER_ITEM_KINDS as readonly unknown[]).includes(kind))
      throw new TypeError(`supplierItems: unknown kind ${String(kind)}`);
    return kind as SupplierItemKind;
  };

  /** What a supplier's code or item name was matched to before (that supplier's, or for all). */
  const matchSupplierItem = (
    supplierId: AccountId | null,
    kind: SupplierItemKind,
    code: string
  ): SupplierItemMatch | null => {
    checkKind(kind);
    const key = uniqueKey(String(code));
    if (key === "") return null;
    const row = x.get<{ variant_id: string; product_unit_id: string | null }>(
      `SELECT s.variant_id, s.product_unit_id FROM product_supplier_item s
       JOIN product_variant v ON v.id = s.variant_id AND v.deleted_at IS NULL
       WHERE s.supplier_id IS ? AND s.kind = ? AND s.code_key = ? AND s.deleted_at IS NULL`,
      supplierId,
      kind,
      key
    );
    return row === undefined
      ? null
      : {
          variantId: row.variant_id,
          productUnitId: row.product_unit_id,
          kind,
          isOwn: supplierId !== null,
        };
  };

  /** Remembers what a supplier's code or item name is (replacing an earlier answer). */
  const rememberSupplierItem = (input: SupplierItemInput): void =>
    x.data.transaction(() => {
      const kind = checkKind(input.kind);
      const code = String(input.code).trim();
      if (code === "") x.fail("INVALID", ta.codeRequired, "code");
      const variant = variantOf(input.variantId);
      if (variant === undefined) return x.fail("NOT_FOUND", ta.variantMissing);
      const productUnitId = input.productUnitId ?? null;
      if (
        productUnitId !== null &&
        x.get(
          "SELECT 1 AS found FROM product_product_unit WHERE id = ? AND product_id = ? AND deleted_at IS NULL",
          productUnitId,
          variant.product_id
        ) === undefined
      )
        x.fail("INVALID", ta.productUnitMismatch, "productUnitId");
      const patch = {
        supplier_type: input.supplierId === null ? null : ACCOUNT_TYPE,
        supplier_id: input.supplierId,
        kind,
        code,
        code_key: uniqueKey(code),
        variant_id: input.variantId,
        product_unit_id: productUnitId,
      };
      const row = x.get<{ id: string; version: number }>(
        `SELECT id, version FROM product_supplier_item
         WHERE supplier_id IS ? AND kind = ? AND code_key = ? AND deleted_at IS NULL`,
        input.supplierId,
        kind,
        patch.code_key
      );
      if (row === undefined) stores.supplierItem.insert(patch);
      else stores.supplierItem.update(row.id, row.version, patch);
    });

  // ----------------------------------------------------------------------- unit aliases ---

  /** The unit a unit code outside GİB's list was said to be (live), or null. */
  const resolveUnitAlias = (unitCode: string): UnitId | null =>
    x.get<{ unit_id: string }>(
      `SELECT a.unit_id FROM product_unit_alias a JOIN product_unit u ON u.id = a.unit_id AND u.deleted_at IS NULL
       WHERE a.unit_code_key = ? AND a.deleted_at IS NULL`,
      uniqueKey(String(unitCode))
    )?.unit_id ?? null;

  /** Remembers which unit a unit code is (replacing an earlier answer). */
  const rememberUnitAlias = (unitCode: string, unitId: UnitId): void =>
    x.data.transaction(() => {
      const code = String(unitCode).trim();
      if (code === "") x.fail("INVALID", ta.codeRequired, "unitCode");
      if (stores.unit.get(unitId) === undefined)
        x.fail("NOT_FOUND", ta.unitMissing);
      const key = uniqueKey(code);
      const row = x.get<{ id: string; version: number }>(
        "SELECT id, version FROM product_unit_alias WHERE unit_code_key = ? AND deleted_at IS NULL",
        key
      );
      const patch = { unit_code: code, unit_code_key: key, unit_id: unitId };
      if (row === undefined) stores.unitAlias.insert(patch);
      else stores.unitAlias.update(row.id, row.version, patch);
    });

  /** Every remembered unit code with its unit (a despatch advice writes them back). */
  const listUnitAliases = (): { unitCode: string; unitId: UnitId }[] =>
    x
      .all<{ unit_code: string; unit_id: string }>(
        "SELECT unit_code, unit_id FROM product_unit_alias WHERE deleted_at IS NULL ORDER BY unit_code_key"
      )
      .map((row) => ({ unitCode: row.unit_code, unitId: row.unit_id }));

  // ---------------------------------------------------------------------------- convert ---

  const factorOf = (productUnitId: ProductUnitId): number => {
    const row = x.get<{ factor: number }>(
      "SELECT factor FROM product_product_unit WHERE id = ?",
      productUnitId
    );
    if (row === undefined)
      return x.fail("NOT_FOUND", texts.products.unitMissing);
    return row.factor;
  };

  /** A quantity in a product unit as base units (`Qty4`), rounded half away from zero. */
  const toBase = (quantity: Qty4, productUnitId: ProductUnitId | null): Qty4 =>
    (productUnitId === null
      ? mulDiv(quantity, 1, 1)
      : mulDiv(quantity, factorOf(productUnitId), BASE_FACTOR)) as Qty4;

  /** A base quantity as that many of a product unit (`Qty4`), rounded half away from zero. */
  const fromBase = (
    quantity: Qty4,
    productUnitId: ProductUnitId | null
  ): Qty4 =>
    (productUnitId === null
      ? mulDiv(quantity, 1, 1)
      : mulDiv(quantity, BASE_FACTOR, factorOf(productUnitId))) as Qty4;

  // --------------------------------------------------------------------------- variants ---

  /** A variant with its product's line fields; null when it (or its product) is gone. */
  const getVariant = (variantId: VariantId): VariantInfo | null => {
    const row = x.get<{
      id: string;
      version: number;
      product_id: string;
      sku: string;
      sku_key: string;
      label: string;
      axis_values: string;
      purchase_price: number | null;
      sale_price: number | null;
      scale_plu: number | null;
      status: Status;
      code: string;
      name: string;
      kind: ProductKind;
      base_unit_id: string;
      tracking: TrackingKind;
      expiry_kind: ExpiryKind;
      vat_rate: number | null;
      group_id: GroupId | null;
      exemption_code: string | null;
      product_status: Status;
    }>(
      `SELECT v.id, v.version, v.product_id, v.sku, v.sku_key, v.label, v.axis_values, v.purchase_price,
              v.sale_price, v.scale_plu, v.status, p.code, p.name, p.kind, p.base_unit_id, p.tracking, p.expiry_kind,
              p.vat_rate, p.group_id, p.exemption_code, p.status AS product_status
       FROM product_variant v JOIN product_product p ON p.id = v.product_id
       WHERE v.id = ? AND v.deleted_at IS NULL AND p.deleted_at IS NULL`,
      variantId
    );
    if (row === undefined) return null;
    return {
      ...toVariant(row),
      productId: row.product_id,
      product: {
        code: row.code,
        name: row.name,
        kind: row.kind,
        baseUnitId: row.base_unit_id,
        tracking: row.tracking,
        expiryKind: row.expiry_kind,
        vat: vatOfRow(x.vat, row.product_id, row),
        status: row.product_status,
      },
    };
  };

  /** The live variants of a product, in the card's order. */
  const listVariants = (productId: ProductId): Variant[] =>
    products.variantRows(productId).map(toVariant);

  /**
   * Variants for a document line picker: active variants of active products that are not
   * services or labour (`STOCKLESS_KINDS`), best match first (by name in Turkish order without a query). The limit keeps the
   * best matches: the rows are ordered by the search's rank before they are cut.
   */
  const pick = (query: string, limit = 50): VariantPick[] => {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
      throw new TypeError("variants.pick: limit is 1 to 1000");
    const ids = search.match(query, 200);
    if (ids !== null && ids.length === 0) return [];
    const rows = x.all<{
      variant_id: string;
      product_id: string;
      code: string;
      name: string;
      label: string;
      sku: string;
      base_unit_id: string;
      symbol: string;
      decimals: number;
      barcode: string | null;
    }>(
      `SELECT v.id AS variant_id, p.id AS product_id, p.code, p.name, v.label, v.sku, p.base_unit_id,
              u.symbol, u.decimals,
              (SELECT b.code FROM product_barcode b WHERE b.variant_id = v.id AND b.deleted_at IS NULL
                ORDER BY b.product_unit_id IS NOT NULL, b.created_at LIMIT 1) AS barcode
       FROM product_product p JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
       JOIN product_unit u ON u.id = p.base_unit_id
       ${ids === null ? "" : "JOIN json_each(?) found ON found.value = p.id"}
       WHERE p.deleted_at IS NULL AND p.status = 'active' AND v.status = 'active' AND p.kind NOT IN (${STOCKLESS_SQL})
       ORDER BY ${ids === null ? "p.name_sort, p.id" : "found.key"}, v.sort LIMIT ?`,
      ...(ids === null ? [] : [JSON.stringify(ids)]),
      limit
    );
    return rows.map((row) => ({
      variantId: row.variant_id,
      productId: row.product_id,
      code: row.code,
      name: row.name,
      variantLabel: row.label,
      sku: row.sku,
      barcode: row.barcode,
      baseUnitId: row.base_unit_id,
      unitSymbol: row.symbol,
      decimals: row.decimals,
    }));
  };

  type PriceColumn = "purchase_price" | "sale_price";
  /** A live variant with one of its prices, for a new one that is not below zero. */
  const pricedRow = (
    variantId: VariantId,
    price: Price4,
    column: PriceColumn,
    field: string
  ) => {
    if (!Number.isSafeInteger(price) || price < 0)
      x.fail("INVALID", x.texts.products.priceNegative, field);
    return (
      x.get<{
        id: string;
        version: number;
        product_id: string;
        price: number | null;
      }>(
        `SELECT v.id, v.version, v.product_id, v.${column} AS price
         FROM product_variant v JOIN product_product p ON p.id = v.product_id
         WHERE v.id = ? AND v.deleted_at IS NULL AND p.deleted_at IS NULL`,
        variantId
      ) ?? x.fail("NOT_FOUND", x.texts.barcodes.variantNotFound, "variantId")
    );
  };

  /**
   * Leaves a goods receipt's price on the card: the variant's last purchase price (before VAT,
   * per base unit). Answers whether it changed; an equal price writes nothing.
   */
  const setPurchasePrice = (variantId: VariantId, price: Price4): boolean =>
    x.data.transaction(() => {
      const row = pricedRow(
        variantId,
        price,
        "purchase_price",
        "purchasePrice"
      );
      if (row.price === price) return false;
      x.stores.variant.update(row.id, row.version, { purchase_price: price });
      return true;
    });

  /**
   * Gives a variant another sale price without writing the rest of its card: a raise of a whole
   * shelf. Answers whether it changed; an equal price writes nothing.
   */
  const setSalePrice = (variantId: VariantId, price: Price4): boolean =>
    x.data.transaction(() => {
      const row = pricedRow(variantId, price, "sale_price", "salePrice");
      if (row.price === price) return false;
      x.stores.variant.update(row.id, row.version, { sale_price: price });
      x.touch(row.product_id);
      x.emit({
        type: "product.variant.priced",
        productId: row.product_id as ProductId,
        variantId,
        before: row.price as Price4 | null,
        after: price,
      });
      return true;
    });

  return {
    lookup,
    ofVariant,
    link,
    unlink,
    generateInternal,
    findCode,
    matchSupplierItem,
    rememberSupplierItem,
    resolveUnitAlias,
    rememberUnitAlias,
    listUnitAliases,
    toBase,
    fromBase,
    getVariant,
    setPurchasePrice,
    setSalePrice,
    listVariants,
    pick,
  };
};

export { createLookups };
export type { LookupsPart, VariantInfo };
