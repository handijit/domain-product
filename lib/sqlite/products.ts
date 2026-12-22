import { isId, uniqueKey } from "@handijitcom/data";
import type { FieldIssue, Row } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { sortKeyTr } from "@handijitcom/tr";
import type { Pct2, Price4, Qty4 } from "@handijitcom/decimal";

import {
  BARCODE_KINDS,
  ACCOUNT_TYPE,
  EXPIRY_KINDS,
  fillText,
  ISSUE_RULES,
  MAX_AXES,
  MAX_SCALE_PLU,
  MAX_VARIANTS,
  PRODUCT_CODE_SERIES,
  PRODUCT_KINDS,
  STATUSES,
  STOCKLESS_KINDS,
  TRACKING_KINDS,
  variantLabel,
} from "@handijitcom/domain-product";
import type {
  Axis,
  AxisId,
  BarcodeKind,
  BulkResult,
  AccountId,
  ExpiryKind,
  GroupId,
  IssueRule,
  PartQualityClass,
  ProductCodeKind,
  ProductCodeSeries,
  ProductDetail,
  ProductId,
  ProductInput,
  ProductKind,
  ProductListInput,
  ProductListRow,
  ProductOtv,
  ProductPage,
  ProductUnitId,
  SerialFormat,
  Status,
  TrackingKind,
  UnitId,
  Variant,
  VariantId,
} from "@handijitcom/domain-product";

import { bool, isJsonObject, parseValues } from "./context";
import type { Internals } from "./context";
import type { ProductSearch } from "./search";

const oneOf = <T extends string>(
  list: readonly T[],
  value: unknown,
  fallback: T,
  what: string
): T => {
  if (value === undefined) return fallback;
  if (!(list as readonly unknown[]).includes(value))
    throw new TypeError(
      `products.save: ${what} is one of ${list.join(", ")}, received ${String(value)}`
    );
  return value as T;
};

const str = (value: unknown, what: string): string => {
  if (typeof value !== "string")
    throw new TypeError(`products.save: ${what} must be a string`);
  return value.trim();
};

/** Whether a kind never keeps stock (a service, labour). */
const isStockless = (kind: string): boolean =>
  (STOCKLESS_KINDS as readonly string[]).includes(kind);

/** A whole number at least 0, or null; anything else is a field issue. */
const wholeOrNull = (value: unknown): number | null | false =>
  value === null || value === undefined
    ? null
    : Number.isSafeInteger(value) && (value as number) >= 0
      ? (value as number)
      : false;

/** A boolean, or undefined when left out; anything else is a programmer's mistake. */
const flag = (value: unknown, what: string): boolean | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean")
    throw new TypeError(`products.save: ${what} must be a boolean`);
  return value;
};

/** An ISO 4217 code in upper case, false when it is not three letters, undefined when left out. */
const currencyOf = (value: unknown): string | false | undefined => {
  if (value === undefined) return undefined;
  const code = str(value, "currency").toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : false;
};

/** A code of `digits` digits, null for none (null or blank), false for any other text. */
const codeOf = (
  value: unknown,
  digits: number,
  what: string
): string | null | false | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const code = str(value, what);
  if (code === "") return null;
  return new RegExp(`^\\d{${String(digits)}}$`).test(code) ? code : false;
};

/** A `Pct2` from 0 to %100, null, or false; undefined when left out. */
const rateOf = (value: unknown): number | null | false | undefined =>
  value === undefined
    ? undefined
    : value === null
      ? null
      : Number.isSafeInteger(value) &&
          (value as number) >= 0 &&
          (value as number) <= 10_000
        ? (value as number)
        : false;

/** The ÖTV as the service checks it: each part false when it is wrong. */
type NormalOtv =
  | { kind: "percent"; rate: number | false; code: string | null | false }
  | { kind: "fixed"; perUnit: number | false; code: string | null | false };

const otvOf = (value: unknown): NormalOtv | null | undefined => {
  if (value === undefined || value === null) return value;
  if (typeof value !== "object")
    throw new TypeError("products.save: otv must be an object or null");
  const otv = value as Partial<{
    kind: unknown;
    rate: unknown;
    perUnit: unknown;
    code: unknown;
  }>;
  const amount = (n: unknown): number | false =>
    Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : false;
  const code = codeOf(otv.code ?? null, 4, "otv code") ?? null;
  if (otv.kind === "percent")
    return { kind: "percent", rate: amount(otv.rate), code };
  if (otv.kind === "fixed")
    return { kind: "fixed", perUnit: amount(otv.perUnit), code };
  throw new TypeError(
    `products.save: otv kind is one of percent, fixed, received ${String(otv.kind)}`
  );
};

/** A card as the service writes it: every default filled in, every text trimmed. */
type Normal = {
  id: ProductId | null;
  version: number | undefined;
  code: string;
  name: string;
  groupId: GroupId | null;
  brand: string;
  kind: ProductKind;
  baseUnitId: UnitId;
  tracking: TrackingKind;
  expiryKind: ExpiryKind;
  shelfLifeDays: number | null | false;
  issueRule: IssueRule;
  serialFormat: SerialFormat | undefined;
  vatRate: number | false;
  // Left out (undefined): the card keeps its own.
  priceIncludesVat: boolean | undefined;
  currency: string | false | undefined;
  trackStock: boolean | undefined;
  otv: NormalOtv | null | undefined;
  withholdingCode: string | null | false | undefined;
  exemptionCode: string | null | false | undefined;
  withholdingTaxRate: number | null | false | undefined;
  weightGrams: number | null | false;
  supportDays: number | null | false | undefined;
  qualityClass: PartQualityClass | null | undefined;
  workType: string | null | false | undefined;
  workHours: number | null | false | undefined;
  components: { productId: string; quantity: number }[] | undefined;
  flags: string[] | undefined;
  description: string;
  status: Status;
  axisIds: AxisId[];
  units: {
    unitId: UnitId;
    factor: number;
    isPurchaseDefault: boolean;
    isSaleDefault: boolean;
  }[];
  variants: {
    id: VariantId | null;
    version: number | undefined;
    key: string;
    sku: string;
    axisValues: Record<string, string>;
    purchasePrice: number | null | false;
    salePrice: number | null | false;
    scalePlu: number | null | false | undefined;
    status: Status;
  }[];
  barcodes: {
    code: string;
    variantKey: string;
    unitId: UnitId | null;
    kind: BarcodeKind;
    supplierId: AccountId | null;
    replaces: string | null;
  }[];
  codes: {
    kind: ProductCodeKind;
    code: string;
    note: string;
    accountId: AccountId | null;
    replaces: string | null;
  }[];
  custom: { custom_json: string; custom_search: string } | undefined;
};

/** The lists a card is checked against: the built-in ones with a sector package's additions. */
type Lists = {
  readonly codeKinds: readonly string[];
  readonly serialFormats: readonly string[];
  readonly qualityClasses: readonly string[];
  readonly flags: readonly string[];
};

/** A kind of work: trimmed, blank as none, longer than 64 characters refused (false). */
const workTypeOf = (
  value: string | null | undefined
): string | null | false | undefined => {
  if (value === undefined || value === null) return value;
  if (typeof value !== "string")
    throw new TypeError("products.save: workType must be a string or null");
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.length > 64 ? false : trimmed;
};

const normalize = (input: ProductInput, lists: Lists): Normal => {
  if (typeof input !== "object" || input === null)
    throw new TypeError("products.save: the input must be an object");
  if (!Array.isArray(input.variants))
    throw new TypeError("products.save: variants must be a list");
  const vat = input.vatRate === undefined ? 2000 : input.vatRate;
  return {
    id: input.id,
    version: input.version,
    code: str(input.code, "code"),
    name: str(input.name, "name"),
    groupId: input.groupId ?? null,
    brand: input.brand === undefined ? "" : str(input.brand, "brand"),
    kind: oneOf(PRODUCT_KINDS, input.kind, "stock", "kind"),
    baseUnitId: input.baseUnitId,
    tracking: oneOf(TRACKING_KINDS, input.tracking, "none", "tracking"),
    expiryKind: oneOf(EXPIRY_KINDS, input.expiryKind, "none", "expiryKind"),
    shelfLifeDays: wholeOrNull(input.shelfLifeDays),
    issueRule: oneOf(ISSUE_RULES, input.issueRule, "fefo", "issueRule"),
    serialFormat:
      input.serialFormat === undefined
        ? undefined
        : oneOf(
            lists.serialFormats,
            input.serialFormat,
            "free",
            "serialFormat"
          ),
    vatRate:
      Number.isSafeInteger(vat) && vat >= 0 && vat <= 10_000 ? vat : false,
    priceIncludesVat: flag(input.priceIncludesVat, "priceIncludesVat"),
    currency: currencyOf(input.currency),
    trackStock: flag(input.trackStock, "trackStock"),
    otv: otvOf(input.otv),
    withholdingCode: codeOf(input.withholdingCode, 3, "withholdingCode"),
    exemptionCode: codeOf(input.exemptionCode, 3, "exemptionCode"),
    withholdingTaxRate: rateOf(input.withholdingTaxRate),
    weightGrams: wholeOrNull(input.weightGrams),
    supportDays:
      input.supportDays === undefined
        ? undefined
        : wholeOrNull(input.supportDays),
    qualityClass:
      input.qualityClass === undefined || input.qualityClass === null
        ? input.qualityClass
        : oneOf(
            lists.qualityClasses,
            input.qualityClass,
            "original",
            "qualityClass"
          ),
    workType: workTypeOf(input.workType),
    workHours:
      input.workHours === undefined
        ? undefined
        : input.workHours === null
          ? null
          : Number.isSafeInteger(input.workHours) &&
              input.workHours >= 1 &&
              input.workHours <= 999
            ? input.workHours
            : false,
    components:
      input.components === undefined
        ? undefined
        : input.components.map((component) => ({
            productId: String(component.productId),
            quantity: component.quantity,
          })),
    flags:
      input.flags === undefined
        ? undefined
        : [
            ...new Set(
              input.flags.map((name) => oneOf(lists.flags, name, "", "flag"))
            ),
          ],
    description:
      input.description === undefined
        ? ""
        : str(input.description, "description"),
    status: oneOf(STATUSES, input.status, "active", "status"),
    axisIds: [...(input.axisIds ?? [])],
    units: (input.units ?? []).map((unit) => ({
      unitId: unit.unitId,
      factor: unit.factor,
      isPurchaseDefault: unit.isPurchaseDefault === true,
      isSaleDefault: unit.isSaleDefault === true,
    })),
    variants: input.variants.map((variant) => ({
      id: variant.id,
      version: variant.version,
      key: String(variant.key),
      sku: str(variant.sku, "sku"),
      axisValues: { ...(variant.axisValues ?? {}) },
      purchasePrice: wholeOrNull(variant.purchasePrice),
      salePrice: wholeOrNull(variant.salePrice),
      scalePlu:
        variant.scalePlu === undefined || variant.scalePlu === null
          ? variant.scalePlu
          : Number.isSafeInteger(variant.scalePlu) &&
              variant.scalePlu >= 1 &&
              variant.scalePlu <= MAX_SCALE_PLU
            ? variant.scalePlu
            : false,
      status: oneOf(STATUSES, variant.status, "active", "variant status"),
    })),
    barcodes: (input.barcodes ?? []).map((barcode) => ({
      code: str(barcode.code, "barcode").replace(/\s+/g, ""),
      variantKey: String(barcode.variantKey),
      unitId: barcode.unitId ?? null,
      kind: oneOf(BARCODE_KINDS, barcode.kind, "manufacturer", "barcode kind"),
      supplierId: barcode.supplierId ?? null,
      replaces: barcode.replaces ?? null,
    })),
    codes: (input.codes ?? []).map((code) => ({
      kind: oneOf(lists.codeKinds, code.kind, "oem", "code kind"),
      code: str(code.code, "code"),
      note: code.note === undefined ? "" : str(code.note, "note"),
      accountId: code.accountId ?? null,
      replaces: code.replaces ?? null,
    })),
    custom: input.custom,
  };
};

type ProductRow = {
  id: string;
  version: number;
  code: string;
  name: string;
  group_id: string | null;
  brand: string;
  kind: ProductKind;
  base_unit_id: string;
  tracking: TrackingKind;
  expiry_kind: ExpiryKind;
  shelf_life_days: number | null;
  issue_rule: IssueRule;
  serial_format: SerialFormat;
  vat_rate: number;
  vat_inclusive: number;
  currency: string;
  track_stock: number;
  otv_kind: string | null;
  otv_rate: number | null;
  otv_per_unit: number | null;
  otv_code: string | null;
  withholding_code: string | null;
  exemption_code: string | null;
  withholding_tax_rate: number | null;
  weight_g: number | null;
  support_days: number | null;
  quality_class: string | null;
  work_type: string | null;
  work_hours: number | null;
  description: string;
  status: Status;
  custom_json: string;
  created_at: string;
  updated_at: string;
};

type VariantRow = {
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
};

/**
 * The card's ÖTV from its columns: one whose kind and amount do not go together (a sync merged
 * two nodes' halves) reads as none, so the next save writes it whole.
 */
const otvFrom = (row: ProductRow): ProductOtv | null =>
  row.otv_kind === "percent" && row.otv_rate !== null
    ? { kind: "percent", rate: row.otv_rate as Pct2, code: row.otv_code }
    : row.otv_kind === "fixed" && row.otv_per_unit !== null
      ? {
          kind: "fixed",
          perUnit: row.otv_per_unit as Price4,
          code: row.otv_code,
        }
      : null;

const toVariant = (row: VariantRow): Variant => ({
  id: row.id,
  version: row.version,
  key: row.id,
  sku: row.sku,
  axisValues: parseValues(row.axis_values),
  label: row.label,
  purchasePrice: row.purchase_price as Price4 | null,
  salePrice: row.sale_price as Price4 | null,
  scalePlu: row.scale_plu,
  status: row.status,
});

/**
 * Pairs `wanted` with the `have` rows of the same key, in order; the rest of each side apart. One
 * whose own key no row has takes the row of the key it replaces (`replacedKey`).
 */
const pairByKey = <W, H>(
  wanted: readonly W[],
  have: readonly H[],
  keyOfWanted: (item: W) => string,
  keyOfHave: (item: H) => string,
  replacedKey: (item: W) => string | null = () => null
): { pairs: [W, H | undefined][]; left: H[] } => {
  const pool = new Map<string, H[]>();
  for (const item of have) {
    const key = keyOfHave(item);
    pool.set(key, [...(pool.get(key) ?? []), item]);
  }
  const own = wanted.map((item) => pool.get(keyOfWanted(item))?.shift());
  const pairs = wanted.map((item, index): [W, H | undefined] => {
    const replaced = own[index] === undefined ? replacedKey(item) : null;
    return [item, replaced === null ? own[index] : pool.get(replaced)?.shift()];
  });
  return { pairs, left: [...pool.values()].flat() };
};

/** A patch of only the columns whose value differs from the row's. */
const changed = (
  row: Row,
  patch: Readonly<Record<string, SqlValue | boolean>>
): Record<string, SqlValue | boolean> =>
  Object.fromEntries(
    Object.entries(patch).filter(([column, value]) => {
      const stored = row[column];
      return typeof value === "boolean"
        ? stored !== (value ? 1 : 0)
        : stored !== value;
    })
  );

/** Product cards. */
type ProductsPart = {
  /** A live card with its axes, units, variants, barcodes and codes; null when there is none. */
  readonly get: (productId: ProductId) => ProductDetail | null;
  /** A page of the list: filtered, sorted, keyset or offset. */
  readonly list: (input?: ProductListInput) => ProductPage;
  /** Adds or changes a whole card; every refusal of it at once (`INVALID`). */
  readonly save: (input: ProductInput) => ProductId;
  /** The names a card is marked with, in name order (a till reads them for each line). */
  readonly flags: (productId: ProductId) => string[];
  readonly setStatus: (ids: readonly ProductId[], status: Status) => BulkResult;
  readonly remove: (ids: readonly ProductId[]) => BulkResult;
  /**
   * Brings removed cards back with the variants, units, barcodes, codes, marks and supplier codes
   * that went with them. A card whose code, a stock code, a PLU or a barcode is another card's by
   * now is skipped with why. A group removed meanwhile leaves the card without one, and a unit
   * removed meanwhile or a supplier's code given to another card stays away.
   */
  readonly restore: (ids: readonly ProductId[]) => BulkResult;
  /**
   * The next free code of the file's own series (`U000001`), or of a given one: `P-000124` after
   * the highest `P-` number a card of the file has or had.
   */
  readonly nextCode: (series?: ProductCodeSeries) => string;
  /** The live variant rows of a card, in its order (for the other parts). */
  readonly variantRows: (productId: string) => VariantRow[];
};

const createProducts = (
  x: Internals,
  search: ProductSearch,
  axesList: () => Axis[]
): ProductsPart => {
  const { texts, stores } = x;
  const t = texts.products;
  const tb = texts.barcodes;

  // ------------------------------------------------------------------------------- read ---

  const variantRows = (productId: string): VariantRow[] =>
    x.all<VariantRow>(
      `SELECT id, version, product_id, sku, sku_key, label, axis_values, purchase_price, sale_price, scale_plu, status
       FROM product_variant WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort, created_at, id`,
      productId
    );

  const flags = (productId: ProductId): string[] =>
    x
      .all<{ flag: string }>(
        "SELECT flag FROM product_flag WHERE product_id = ? AND deleted_at IS NULL ORDER BY flag",
        productId
      )
      .map((row) => row.flag);

  const get = (productId: ProductId): ProductDetail | null => {
    const row = x.get<ProductRow>(
      "SELECT * FROM product_product WHERE id = ? AND deleted_at IS NULL",
      productId
    );
    if (row === undefined) return null;
    const axisIds = x
      .all<{ axis_id: string }>(
        `SELECT axis_id FROM product_product_axis WHERE product_id = ? AND deleted_at IS NULL
         ORDER BY sort, created_at, id`,
        productId
      )
      .map((axis) => axis.axis_id);
    const units = x
      .all<{
        id: string;
        unit_id: string;
        factor: number;
        is_purchase_default: number;
        is_sale_default: number;
      }>(
        `SELECT id, unit_id, factor, is_purchase_default, is_sale_default FROM product_product_unit
         WHERE product_id = ? AND deleted_at IS NULL ORDER BY factor, created_at, id`,
        productId
      )
      .map((unit) => ({
        id: unit.id,
        unitId: unit.unit_id,
        factor: unit.factor as Qty4,
        isPurchaseDefault: bool(unit.is_purchase_default),
        isSaleDefault: bool(unit.is_sale_default),
      }));
    const barcodes = x
      .all<{
        code: string;
        variant_id: string;
        unit_id: string | null;
        kind: BarcodeKind;
        supplier_id: string | null;
      }>(
        `SELECT b.code, b.variant_id, pu.unit_id, b.kind, b.supplier_id FROM product_barcode b
         JOIN product_variant v ON v.id = b.variant_id
         LEFT JOIN product_product_unit pu ON pu.id = b.product_unit_id
         WHERE v.product_id = ? AND b.deleted_at IS NULL AND v.deleted_at IS NULL
         ORDER BY b.created_at, b.id`,
        productId
      )
      .map((barcode) => ({
        code: barcode.code,
        variantKey: barcode.variant_id,
        // A barcode whose unit the card no longer has (two nodes' edits merged) keeps naming
        // that unit, so saving the card asks for it instead of reading it as the base unit.
        unitId: barcode.unit_id,
        kind: barcode.kind,
        supplierId: barcode.supplier_id,
      }));
    const codes = x
      .all<{
        kind: ProductCodeKind;
        code: string;
        note: string;
        account_id: string | null;
      }>(
        `SELECT kind, code, note, account_id FROM product_product_code
         WHERE product_id = ? AND deleted_at IS NULL ORDER BY created_at, id`,
        productId
      )
      .map((code) => ({
        kind: code.kind,
        code: code.code,
        note: code.note,
        accountId: code.account_id,
      }));
    return {
      id: row.id,
      version: row.version,
      code: row.code,
      name: row.name,
      groupId: row.group_id,
      brand: row.brand,
      kind: row.kind,
      baseUnitId: row.base_unit_id,
      tracking: row.tracking,
      expiryKind: row.expiry_kind,
      shelfLifeDays: row.shelf_life_days,
      issueRule: row.issue_rule,
      serialFormat: row.serial_format,
      vatRate: row.vat_rate as Pct2,
      priceIncludesVat: bool(row.vat_inclusive),
      currency: row.currency,
      trackStock: !isStockless(row.kind) && bool(row.track_stock),
      otv: otvFrom(row),
      withholdingCode: row.withholding_code,
      exemptionCode: row.exemption_code,
      withholdingTaxRate: row.withholding_tax_rate as Pct2 | null,
      weightGrams: row.weight_g,
      supportDays: row.support_days,
      qualityClass: row.quality_class,
      workType: row.work_type,
      workHours: row.work_hours,
      components: x
        .all<{ part_id: string; quantity: number }>(
          `SELECT part_id, quantity FROM product_component
           WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort, created_at, id`,
          productId
        )
        .map((component) => ({
          productId: component.part_id,
          quantity: component.quantity as Qty4,
        })),
      flags: flags(productId),
      description: row.description,
      status: row.status,
      axisIds,
      units,
      variants: variantRows(productId).map(toVariant),
      barcodes,
      codes,
      customJson: row.custom_json,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  const SORTS = {
    name: "p.name_sort",
    code: "p.code_key",
    updated: "p.updated_at",
    // Never null: a cursor compares it.
    price:
      "COALESCE((SELECT MIN(v.sale_price) FROM product_variant v WHERE v.product_id = p.id AND v.deleted_at IS NULL), -1)",
  } as const;

  const list = (input: ProductListInput = {}): ProductPage => {
    const sort = input.sort ?? "name";
    const column = SORTS[sort];
    if (column === undefined)
      throw new TypeError(`products.list: unknown sort ${String(sort)}`);
    const descending = input.direction === "desc";
    const limit = input.limit ?? 50;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000)
      throw new TypeError("products.list: limit is 1 to 5000");
    const offset = input.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw new TypeError("products.list: offset is a whole number from 0");
    const where: string[] = ["p.deleted_at IS NULL"];
    const params: SqlValue[] = [];
    // Every card the words find, however many: the count is the real one.
    const words = search.filter(input.query ?? "");
    if (words !== null) {
      where.push(words.sql);
      params.push(...words.params);
    }
    if (input.ids !== undefined && input.ids !== null) {
      where.push("p.id IN (SELECT value FROM json_each(?))");
      params.push(JSON.stringify(input.ids));
    }
    const status = input.status ?? "all";
    if (status !== "all") {
      where.push("p.status = ?");
      params.push(oneOf(STATUSES, status, "active", "status"));
    }
    if (input.kind !== undefined && input.kind !== null) {
      const kinds = (
        typeof input.kind === "string" ? [input.kind] : input.kind
      ).map((kind) => oneOf(PRODUCT_KINDS, kind, "stock", "kind"));
      where.push("p.kind IN (SELECT value FROM json_each(?))");
      params.push(JSON.stringify(kinds));
    }
    if (input.flag !== undefined && input.flag !== null) {
      const names = (
        typeof input.flag === "string" ? [input.flag] : input.flag
      ).map((name) => oneOf(x.flags, name, "", "flag"));
      where.push(
        "p.id IN (SELECT product_id FROM product_flag WHERE flag IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL)"
      );
      params.push(JSON.stringify(names));
    }
    if (input.groupId !== undefined && input.groupId !== null) {
      where.push(
        `p.group_id IN (WITH RECURSIVE g(id) AS (SELECT value FROM json_each(?) UNION SELECT c.id FROM product_group c JOIN g ON c.parent_id = g.id WHERE c.deleted_at IS NULL) SELECT id FROM g)`
      );
      params.push(
        JSON.stringify(
          typeof input.groupId === "string" ? [input.groupId] : input.groupId
        )
      );
    }
    const filter = where.join(" AND ");
    const { n: total } = x.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM product_product p WHERE ${filter}`,
      ...params
    ) as { n: number };
    const page: string[] = [];
    const pageParams: SqlValue[] = [];
    if (input.after !== undefined && input.after !== null) {
      page.push(`(${column}, p.id) ${descending ? "<" : ">"} (?, ?)`);
      // A price is a number: compared as text it would come after every one.
      pageParams.push(
        sort === "price" ? Number(input.after.key) : input.after.key,
        input.after.id
      );
    }
    const direction = descending ? "DESC" : "ASC";
    const found = x.all<{ id: string; sort_value: string | number }>(
      `SELECT p.id, ${column} AS sort_value FROM product_product p
       WHERE ${[filter, ...page].join(" AND ")}
       ORDER BY ${column} ${direction}, p.id ${direction} LIMIT ? OFFSET ?`,
      ...params,
      ...pageParams,
      limit + 1,
      input.after === undefined || input.after === null ? offset : 0
    );
    const more = found.length > limit;
    const pageIds = found.slice(0, limit);
    const rows = x.all<{
      id: string;
      version: number;
      code: string;
      name: string;
      brand: string;
      group_id: string | null;
      group_name: string | null;
      base_unit_id: string;
      unit_symbol: string;
      decimals: number;
      kind: ProductKind;
      tracking: TrackingKind;
      expiry_kind: ExpiryKind;
      status: Status;
      updated_at: string;
      variant_count: number;
      barcode: string | null;
      sale_price: number | null;
    }>(
      `SELECT p.id, p.version, p.code, p.name, p.brand, p.group_id, g.name AS group_name, p.base_unit_id,
              u.symbol AS unit_symbol, u.decimals, p.kind, p.tracking, p.expiry_kind, p.status, p.updated_at,
              (SELECT COUNT(*) FROM product_variant v WHERE v.product_id = p.id AND v.deleted_at IS NULL) AS variant_count,
              (SELECT b.code FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
                WHERE v.product_id = p.id AND b.deleted_at IS NULL AND v.deleted_at IS NULL
                ORDER BY b.product_unit_id IS NOT NULL, b.created_at, b.id LIMIT 1) AS barcode,
              (SELECT MIN(v.sale_price) FROM product_variant v WHERE v.product_id = p.id AND v.deleted_at IS NULL) AS sale_price
       FROM product_product p
       JOIN product_unit u ON u.id = p.base_unit_id
       LEFT JOIN product_group g ON g.id = p.group_id
       WHERE p.id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(pageIds.map((row) => row.id))
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const last = pageIds.at(-1);
    return {
      total,
      next:
        more && last !== undefined
          ? { key: String(last.sort_value), id: last.id }
          : null,
      rows: pageIds.map(({ id }): ProductListRow => {
        const row = byId.get(id) as (typeof rows)[number];
        return {
          id: row.id,
          version: row.version,
          code: row.code,
          name: row.name,
          brand: row.brand,
          groupId: row.group_id,
          groupName: row.group_name,
          baseUnitId: row.base_unit_id,
          unitSymbol: row.unit_symbol,
          unitDecimals: row.decimals,
          barcode: row.barcode,
          variantCount: row.variant_count,
          kind: row.kind,
          tracking: row.tracking,
          expiryKind: row.expiry_kind,
          salePrice: row.sale_price as Price4 | null,
          status: row.status,
          updatedAt: row.updated_at,
        };
      }),
    };
  };

  // --------------------------------------------------------------------------- validate ---

  const validate = (
    input: Normal,
    before: ProductDetail | null
  ): FieldIssue[] => {
    const issues: FieldIssue[] = [];
    const add = (field: string, message: string): void => {
      issues.push({ field, message });
    };
    const productId = input.id;
    if (input.code === "") add("code", t.codeRequired);
    else if (
      x.get(
        "SELECT 1 AS taken FROM product_product WHERE code_key = ? AND deleted_at IS NULL AND id IS NOT ?",
        uniqueKey(input.code),
        productId
      ) !== undefined
    )
      add("code", t.codeTaken);
    if (input.name === "") add("name", t.nameRequired);
    if (stores.unit.get(input.baseUnitId) === undefined)
      add("baseUnitId", t.baseUnitMissing);
    if (input.groupId !== null && stores.group.get(input.groupId) === undefined)
      add("groupId", t.groupMissing);
    if (input.vatRate === false) add("vatRate", t.vatInvalid);
    if (input.currency === false) add("currency", t.currencyInvalid);
    if (input.trackStock === true && input.kind === "service")
      add("trackStock", t.serviceStock);
    if (input.trackStock === true && input.kind === "labor")
      add("trackStock", t.laborStock);
    if (input.otv) {
      if (input.otv.kind === "percent" && input.otv.rate === false)
        add("otv.rate", t.otvRateInvalid);
      if (input.otv.kind === "fixed" && input.otv.perUnit === false)
        add("otv.perUnit", t.otvAmountInvalid);
      if (input.otv.code === false) add("otv.code", t.otvCodeInvalid);
    }
    if (input.withholdingCode === false)
      add("withholdingCode", t.withholdingCodeInvalid);
    if (input.exemptionCode === false)
      add("exemptionCode", t.exemptionCodeInvalid);
    if (input.withholdingTaxRate === false)
      add("withholdingTaxRate", t.withholdingTaxRateInvalid);
    if (input.shelfLifeDays === false) add("shelfLifeDays", t.shelfLifeInvalid);
    if (input.weightGrams === false) add("weightGrams", t.weightInvalid);
    if (input.supportDays === false) add("supportDays", t.supportDaysInvalid);
    if (input.workType === false) add("workType", t.workTypeInvalid);
    if (input.workHours === false) add("workHours", t.workHoursInvalid);
    if (input.components !== undefined) {
      const seen = new Set<string>();
      for (const component of input.components) {
        const field = `components.${component.productId}`;
        if (seen.has(component.productId)) add(field, t.componentTwice);
        seen.add(component.productId);
        if (
          !Number.isSafeInteger(component.quantity) ||
          component.quantity <= 0
        )
          add(field, t.componentQuantity);
        if (input.id !== null && component.productId === input.id) {
          add(field, t.componentSelf);
          continue;
        }
        const part = x.get<{ kind: ProductKind }>(
          "SELECT kind FROM product_product WHERE id = ? AND deleted_at IS NULL",
          component.productId
        );
        if (part === undefined) add(field, t.componentMissing);
        else if (isStockless(part.kind)) add(field, t.componentNotGoods);
      }
    }
    if (input.custom !== undefined) {
      if (
        !isJsonObject(input.custom.custom_json) ||
        typeof input.custom.custom_search !== "string"
      )
        add("custom", t.customInvalid);
    }

    // Axes: at most three, each once, each live.
    if (input.axisIds.length > MAX_AXES)
      add("axisIds", fillText(t.tooManyAxes, { max: MAX_AXES }));
    if (new Set(input.axisIds).size !== input.axisIds.length)
      add("axisIds", t.axisTwice);
    const axes = axesList();
    const axisById = new Map(axes.map((axis) => [axis.id, axis]));
    if (input.axisIds.some((axisId) => !axisById.has(axisId)))
      add("axisIds", t.axisMissing);

    // Variants: at least one, keys and stock codes once each, stock codes free elsewhere.
    if (input.variants.length === 0) add("variants", t.noVariant);
    if (input.variants.length > MAX_VARIANTS)
      add("variants", fillText(t.tooManyVariants, { max: MAX_VARIANTS }));
    const keys = new Set<string>();
    const skus = new Set<string>();
    const plus = new Set<number>();
    const ownVariants = new Set((before?.variants ?? []).map((v) => v.id));
    for (const variant of input.variants) {
      const field = `variants.${variant.key}`;
      if (keys.has(variant.key)) add(field, t.variantKeyTwice);
      keys.add(variant.key);
      if (variant.id !== null && !ownVariants.has(variant.id))
        add(field, fillText(t.variantMissing, { sku: variant.sku }));
      if (variant.sku === "") {
        add(`${field}.sku`, t.skuRequired);
      } else {
        const key = uniqueKey(variant.sku);
        if (skus.has(key))
          add(`${field}.sku`, fillText(t.skuTwice, { sku: variant.sku }));
        skus.add(key);
        if (
          x.get(
            "SELECT 1 AS taken FROM product_variant WHERE sku_key = ? AND deleted_at IS NULL AND product_id IS NOT ?",
            key,
            productId
          ) !== undefined
        )
          add(`${field}.sku`, fillText(t.skuTaken, { sku: variant.sku }));
      }
      if (variant.scalePlu === false)
        add(`${field}.scalePlu`, t.scalePluInvalid);
      else if (variant.scalePlu !== undefined && variant.scalePlu !== null) {
        const plu = variant.scalePlu;
        if (plus.has(plu))
          add(`${field}.scalePlu`, fillText(t.scalePluTwice, { plu }));
        plus.add(plu);
        const owner = x.get<{ name: string }>(
          `SELECT p.name FROM product_variant v JOIN product_product p ON p.id = v.product_id
           WHERE v.scale_plu = ? AND v.deleted_at IS NULL AND v.product_id IS NOT ?`,
          plu,
          productId
        );
        if (owner !== undefined)
          add(
            `${field}.scalePlu`,
            fillText(t.scalePluTaken, { plu, name: owner.name })
          );
      }
      const valuesFit = Object.entries(variant.axisValues).every(
        ([axisId, valueId]) =>
          axisById.get(axisId)?.values.some((value) => value.id === valueId) ===
          true
      );
      if (!valuesFit)
        add(
          `${field}.axisValues`,
          fillText(t.variantValue, { sku: variant.sku })
        );
      if (variant.purchasePrice === false)
        add(`${field}.purchasePrice`, t.priceNegative);
      if (variant.salePrice === false)
        add(`${field}.salePrice`, t.priceNegative);
    }

    // A kept variant that says nothing keeps its PLU: another of the card may not take it.
    for (const variant of input.variants) {
      const kept =
        variant.scalePlu === undefined
          ? before?.variants.find((own) => own.id === variant.id)?.scalePlu
          : undefined;
      if (kept !== undefined && kept !== null && plus.has(kept))
        add(
          `variants.${variant.key}.scalePlu`,
          fillText(t.scalePluTwice, { plu: kept })
        );
    }

    // Units beside the base unit: each once, each live, each with a factor above zero.
    const unitIds = new Set<string>();
    for (const unit of input.units) {
      if (unit.unitId === input.baseUnitId) add("units", t.baseUnitRepeated);
      if (unitIds.has(unit.unitId)) add("units", t.unitTwice);
      unitIds.add(unit.unitId);
      if (stores.unit.get(unit.unitId) === undefined)
        add("units", t.unitMissing);
      if (!Number.isSafeInteger(unit.factor) || unit.factor <= 0)
        add("units", t.factorInvalid);
    }

    // Barcodes: on a variant of the card, once each, free elsewhere, in a unit of the card.
    const codes = new Set<string>();
    for (const barcode of input.barcodes) {
      const field = `barcodes.${barcode.code}`;
      if (barcode.code === "") {
        add("barcodes", tb.required);
        continue;
      }
      if (barcode.code.length > 64) add(field, tb.tooLong);
      if (!keys.has(barcode.variantKey))
        add(field, fillText(tb.orphan, { code: barcode.code }));
      const key = uniqueKey(barcode.code);
      if (codes.has(key))
        add(field, fillText(tb.twice, { code: barcode.code }));
      codes.add(key);
      const owner = x.get<{ product_id: string; name: string }>(
        `SELECT v.product_id, p.name FROM product_barcode b
         JOIN product_variant v ON v.id = b.variant_id JOIN product_product p ON p.id = v.product_id
         WHERE b.code_key = ? AND b.deleted_at IS NULL AND v.deleted_at IS NULL AND p.deleted_at IS NULL
           AND v.product_id IS NOT ?`,
        key,
        productId
      );
      if (owner !== undefined)
        add(
          field,
          fillText(tb.taken, { code: barcode.code, name: owner.name })
        );
      if (
        barcode.unitId !== null &&
        barcode.unitId !== input.baseUnitId &&
        !unitIds.has(barcode.unitId)
      )
        add(field, fillText(tb.unit, { code: barcode.code }));
    }
    for (const code of input.codes)
      if (code.code === "") add("codes", texts.codes.required);
    return issues;
  };

  // ------------------------------------------------------------------------------- save ---

  const nodePrefix = (): string =>
    x.sequences.format(0, { prefix: PRODUCT_CODE_SERIES.prefix }).slice(0, -1);

  /** Keeps the code series ahead of a code typed by hand in its own form (U000123). */
  const syncSeries = (code: string): void => {
    const prefix = nodePrefix();
    if (!code.startsWith(prefix)) return;
    const rest = code.slice(prefix.length);
    if (/^\d{1,15}$/.test(rest))
      x.sequences.ensureAtLeast(PRODUCT_CODE_SERIES.key, Number(rest));
  };

  const save = (input: ProductInput): ProductId => {
    const card = normalize(input, x);
    if (card.id !== null && !isId(card.id))
      throw new TypeError("products.save: id must be a product id or null");
    return x.data.transaction(() => {
      const before = card.id === null ? null : get(card.id);
      if (card.id !== null && before === null) x.fail("NOT_FOUND", t.notFound);
      const issues = validate(card, before);
      const keptVariants = new Set(
        card.variants.flatMap((variant) =>
          variant.id === null ? [] : [variant.id]
        )
      );
      const dropped = (before?.variants ?? []).filter(
        (variant) => !keptVariants.has(variant.id)
      );
      const keptUnits = new Set(card.units.map((unit) => unit.unitId));
      const droppedUnits = (before?.units ?? []).filter(
        (unit) => !keptUnits.has(unit.unitId)
      );
      if (issues.length === 0) {
        const productId = card.id as ProductId;
        for (const variant of dropped)
          issues.push(
            ...x.collect("variants", (refuse) => {
              x.emit({
                type: "product.variant.removing",
                productId,
                variantId: variant.id,
                sku: variant.sku,
                refuse,
              });
            })
          );
        for (const unit of droppedUnits)
          issues.push(
            ...x.collect("units", (refuse) => {
              x.emit({
                type: "product.product_unit.removing",
                productId,
                productUnitId: unit.id,
                unitId: unit.unitId,
                refuse,
              });
            })
          );
      }
      issues.push(
        ...x.collect("id", (refuse) => {
          x.emit({ type: "product.product.saving", before, input, refuse });
        })
      );
      x.refuseAll(issues);
      return write(card, before, dropped, droppedUnits);
    });
  };

  /**
   * The taxes, price terms, support period and quality class: what the input gives, else the
   * stored card's, else the defaults.
   */
  const termsOf = (
    card: Normal,
    before: ProductDetail | null
  ): Record<string, SqlValue | boolean> => {
    const keptOtv = before?.otv ?? null;
    const otv =
      card.otv === undefined ? keptOtv : (card.otv as ProductOtv | null);
    // A service's or labour's card always reads `trackStock: false`, so a card saved back from it
    // with another kind says nothing by that false: goods made of one keep stock, as new goods.
    const wasStockless = before !== null && isStockless(before.kind);
    const given =
      wasStockless && card.trackStock === false ? undefined : card.trackStock;
    const trackStock = isStockless(card.kind)
      ? false
      : (given ??
        (before !== null && !wasStockless ? before.trackStock : true));
    const keep = <T>(given: T | false | undefined, kept: T): T =>
      given === undefined ? kept : (given as T);
    return {
      vat_inclusive: card.priceIncludesVat ?? before?.priceIncludesVat ?? false,
      currency: keep(card.currency, before?.currency ?? "TRY"),
      track_stock: trackStock,
      otv_kind: otv?.kind ?? null,
      otv_rate: otv?.kind === "percent" ? otv.rate : null,
      otv_per_unit: otv?.kind === "fixed" ? otv.perUnit : null,
      otv_code: otv?.code ?? null,
      withholding_code: keep(
        card.withholdingCode,
        before?.withholdingCode ?? null
      ),
      exemption_code: keep(card.exemptionCode, before?.exemptionCode ?? null),
      withholding_tax_rate: keep(
        card.withholdingTaxRate,
        before?.withholdingTaxRate ?? null
      ),
      support_days: keep(card.supportDays, before?.supportDays ?? null),
      quality_class: keep(card.qualityClass, before?.qualityClass ?? null),
      work_type: keep(card.workType, before?.workType ?? null),
      work_hours: keep(card.workHours, before?.workHours ?? null),
    };
  };

  const write = (
    card: Normal,
    before: ProductDetail | null,
    dropped: readonly Variant[],
    droppedUnits: readonly ProductDetail["units"][number][]
  ): ProductId => {
    const isNew = before === null;
    const serialFormat =
      card.tracking === "serial"
        ? (card.serialFormat ?? before?.serialFormat ?? "free")
        : "free";
    const values: Record<string, SqlValue | boolean> = {
      code: card.code,
      code_key: uniqueKey(card.code),
      name: card.name,
      name_sort: sortKeyTr(card.name),
      group_id: card.groupId,
      brand: card.brand,
      kind: card.kind,
      base_unit_id: card.baseUnitId,
      tracking: card.tracking,
      expiry_kind: card.expiryKind,
      shelf_life_days: card.shelfLifeDays as number | null,
      issue_rule: card.issueRule,
      serial_format: serialFormat,
      has_variants: card.variants.length > 1 || card.axisIds.length > 0,
      vat_rate: card.vatRate as number,
      ...termsOf(card, before),
      weight_g: card.weightGrams as number | null,
      description: card.description,
      status: card.status,
      ...(card.custom === undefined
        ? {}
        : {
            custom_json: card.custom.custom_json,
            custom_search: card.custom.custom_search,
          }),
    };
    let productId: ProductId;
    let rowChanged = true;
    if (before === null) {
      productId = stores.product.insert(values).id as ProductId;
      syncSeries(card.code);
    } else {
      productId = before.id;
      const row = stores.product.require(productId);
      const diff = changed(row, values);
      rowChanged = Object.keys(diff).length > 0;
      stores.product.update(productId, x.versionOf(row, card.version), diff);
    }
    const partsFrom = x.data.journal.lastSeq();

    // Axes, in the card's order.
    const axisRows = isNew
      ? []
      : stores.productAxis.list({
          where: "product_id = ?",
          params: [productId],
        });
    const axisPairs = pairByKey(
      card.axisIds,
      axisRows,
      (axisId) => axisId,
      (row) => row.axis_id as string
    );
    for (const row of axisPairs.left)
      stores.productAxis.remove(row.id as string, row.version as number);
    axisPairs.pairs.forEach(([axisId, row], index) => {
      if (row === undefined)
        stores.productAxis.insert({
          product_id: productId,
          axis_id: axisId,
          sort: index + 1,
        });
      else if (row.sort !== index + 1)
        stores.productAxis.update(row.id as string, row.version as number, {
          sort: index + 1,
        });
    });

    // Units: a kept unit keeps its id, so barcodes and document lines keep pointing at it.
    const unitRows = isNew
      ? []
      : stores.productUnit.list({
          where: "product_id = ?",
          params: [productId],
        });
    const productUnitOf = new Map<string, string>();
    const unitPairs = pairByKey(
      card.units,
      unitRows,
      (unit) => unit.unitId,
      (row) => row.unit_id as string
    );
    for (const [unit, row] of unitPairs.pairs) {
      const patch = {
        factor: unit.factor,
        is_purchase_default: unit.isPurchaseDefault,
        is_sale_default: unit.isSaleDefault,
      };
      if (row === undefined) {
        const created = stores.productUnit.insert({
          ...patch,
          product_id: productId,
          unit_id: unit.unitId,
        });
        productUnitOf.set(unit.unitId, created.id as string);
      } else {
        const diff = changed(row, patch);
        if (Object.keys(diff).length > 0)
          stores.productUnit.update(
            row.id as string,
            row.version as number,
            diff
          );
        productUnitOf.set(unit.unitId, row.id as string);
      }
    }

    // Variants: dropped ones go first (the ledger let them go), with what a supplier calls
    // them, so a new variant may take a dropped one's stock code in the same save.
    for (const variant of dropped) {
      for (const item of stores.supplierItem.list({
        where: "variant_id = ?",
        params: [variant.id],
      }))
        stores.supplierItem.remove(item.id as string, item.version as number);
      const row = stores.variant.require(variant.id);
      stores.variant.remove(variant.id, row.version as number);
    }
    // Then kept ones are changed by id and new ones added.
    const savedVariants: { variantId: VariantId; isNew: boolean }[] = [];
    const axes = axesList();
    const rows = new Map(
      (isNew ? [] : variantRows(productId)).map((row) => [row.id, row])
    );
    const variantIdOfKey = new Map<string, string>();
    // A variant the card read at another version was changed since: refused before any write.
    for (const variant of card.variants)
      if (variant.id !== null && variant.version !== undefined)
        stores.variant.update(variant.id, variant.version, {});
    const renamed = card.variants.filter((variant) => {
      if (variant.id === null) return false;
      return (
        (rows.get(variant.id) as VariantRow).sku_key !== uniqueKey(variant.sku)
      );
    });
    // A renamed variant lets its old stock code go: when any variant (renamed or new) takes one,
    // every renamed variant passes through a temporary key first (two swapping stock codes, or a
    // new variant taking a kept one's old code), so the unique key never sees both at once.
    const freedKeys = new Set(
      renamed.map(
        (variant) => (rows.get(variant.id as string) as VariantRow).sku_key
      )
    );
    if (card.variants.some((variant) => freedKeys.has(uniqueKey(variant.sku))))
      for (const variant of renamed) {
        const row = rows.get(variant.id as string) as VariantRow;
        const updated = stores.variant.update(row.id, row.version, {
          sku_key: `~${row.id}`,
        });
        rows.set(row.id, { ...row, version: updated.version as number });
      }
    // A PLU let go goes first, so two variants of the card may swap theirs.
    const letGo = new Set<string>();
    for (const variant of card.variants) {
      const stored =
        variant.id === null ? null : stores.variant.require(variant.id);
      if (
        stored !== null &&
        stored.scale_plu !== null &&
        variant.scalePlu !== undefined &&
        variant.scalePlu !== stored.scale_plu
      ) {
        letGo.add(stored.id as string);
        stores.variant.update(stored.id as string, stored.version as number, {
          scale_plu: null,
        });
      }
    }
    card.variants.forEach((variant, index) => {
      const patch = {
        sku: variant.sku,
        sku_key: uniqueKey(variant.sku),
        label: variantLabel(
          variant.axisValues,
          card.axisIds,
          axes,
          texts.axes.labelSeparator
        ),
        axis_values: JSON.stringify(variant.axisValues),
        purchase_price: variant.purchasePrice as number | null,
        sale_price: variant.salePrice as number | null,
        ...(variant.scalePlu === undefined
          ? {}
          : { scale_plu: variant.scalePlu as number | null }),
        status: variant.status,
        sort: index + 1,
      };
      if (variant.id === null) {
        const created = stores.variant.insert({
          ...patch,
          product_id: productId,
        });
        variantIdOfKey.set(variant.key, created.id as string);
        savedVariants.push({ variantId: created.id as VariantId, isNew: true });
        return;
      }
      const row = stores.variant.require(variant.id);
      const diff = changed(row, patch);
      const isChanged = Object.keys(diff).length > 0;
      if (isChanged)
        stores.variant.update(variant.id, row.version as number, diff);
      if (isChanged || letGo.has(variant.id))
        savedVariants.push({ variantId: variant.id, isNew: false });
      variantIdOfKey.set(variant.key, variant.id);
      variantIdOfKey.set(variant.id, variant.id);
    });

    // Barcodes: matched by their folded code, so a kept one keeps its id.
    const barcodeRows = isNew
      ? []
      : x.all<Row>(
          `SELECT b.* FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
           WHERE v.product_id = ? AND b.deleted_at IS NULL`,
          productId
        );
    const barcodePairs = pairByKey(
      card.barcodes,
      barcodeRows,
      (barcode) => uniqueKey(barcode.code),
      (row) => row.code_key as string,
      ({ replaces }) => (replaces === null ? null : uniqueKey(replaces))
    );
    for (const row of barcodePairs.left)
      stores.barcode.remove(row.id as string, row.version as number);
    for (const [barcode, row] of barcodePairs.pairs) {
      const patch = {
        code: barcode.code,
        code_key: uniqueKey(barcode.code),
        variant_id: variantIdOfKey.get(barcode.variantKey) as string,
        product_unit_id:
          barcode.unitId === null || barcode.unitId === card.baseUnitId
            ? null
            : (productUnitOf.get(barcode.unitId) as string),
        kind: barcode.kind,
        supplier_type: barcode.supplierId === null ? null : ACCOUNT_TYPE,
        supplier_id: barcode.supplierId,
      };
      if (row === undefined) stores.barcode.insert(patch);
      else {
        const diff = changed(row, patch);
        if (Object.keys(diff).length > 0)
          stores.barcode.update(row.id as string, row.version as number, diff);
      }
    }

    // What a supplier names in a dropped unit goes with it.
    for (const unit of droppedUnits) {
      for (const item of stores.supplierItem.list({
        where: "product_unit_id = ?",
        params: [unit.id],
      }))
        stores.supplierItem.update(item.id as string, item.version as number, {
          product_unit_id: null,
        });
      const row = stores.productUnit.require(unit.id);
      stores.productUnit.remove(unit.id, row.version as number);
    }

    // Product codes: matched by kind and folded code.
    const codeRows = isNew
      ? []
      : stores.productCode.list({
          where: "product_id = ?",
          params: [productId],
        });
    const codePairs = pairByKey(
      card.codes,
      codeRows,
      (code) => `${code.kind}|${uniqueKey(code.code)}`,
      (row) => `${row.kind as string}|${row.code_key as string}`,
      ({ kind, replaces }) =>
        replaces === null ? null : `${kind}|${uniqueKey(replaces)}`
    );
    for (const row of codePairs.left)
      stores.productCode.remove(row.id as string, row.version as number);
    for (const [code, row] of codePairs.pairs) {
      const patch = {
        kind: code.kind,
        code: code.code,
        code_key: uniqueKey(code.code),
        note: code.note,
        account_type: code.accountId === null ? null : ACCOUNT_TYPE,
        account_id: code.accountId,
      };
      if (row === undefined)
        stores.productCode.insert({ ...patch, product_id: productId });
      else {
        const diff = changed(row, patch);
        if (Object.keys(diff).length > 0)
          stores.productCode.update(
            row.id as string,
            row.version as number,
            diff
          );
      }
    }

    // The parts the card brings along: matched by their part, in the given order; left out, kept.
    if (card.components !== undefined) {
      const componentRows = isNew
        ? []
        : stores.component.list({
            where: "product_id = ?",
            params: [productId],
          });
      const componentPairs = pairByKey(
        card.components,
        componentRows,
        (component) => component.productId,
        (row) => row.part_id as string
      );
      for (const row of componentPairs.left)
        stores.component.remove(row.id as string, row.version as number);
      componentPairs.pairs.forEach(([component, row], sort) => {
        const patch = { quantity: component.quantity, sort };
        if (row === undefined)
          stores.component.insert({
            ...patch,
            product_id: productId,
            part_id: component.productId,
          });
        else {
          const diff = changed(row, patch);
          if (Object.keys(diff).length > 0)
            stores.component.update(
              row.id as string,
              row.version as number,
              diff
            );
        }
      });
    }

    // The names the card is marked with; left out, kept.
    if (card.flags !== undefined) {
      const flagPairs = pairByKey(
        card.flags,
        isNew
          ? []
          : stores.flag.list({
              where: "product_id = ?",
              params: [productId],
            }),
        (name) => name,
        (row) => row.flag as string
      );
      for (const row of flagPairs.left)
        stores.flag.remove(row.id as string, row.version as number);
      for (const [name, row] of flagPairs.pairs)
        if (row === undefined)
          stores.flag.insert({ product_id: productId, flag: name });
    }

    // A change of the card's parts alone moves the card's version too (the optimistic lock of
    // the whole card).
    if (!rowChanged && x.data.journal.lastSeq() > partsFrom) x.touch(productId);
    search.index(productId);
    for (const saved of savedVariants)
      x.emit({ type: "product.variant.saved", productId, ...saved });
    x.emit({
      type: "product.product.saved",
      productId,
      isNew,
      variantIds: card.variants.map(
        (variant) => variantIdOfKey.get(variant.key) as VariantId
      ),
    });
    return productId;
  };

  // ------------------------------------------------------------------- status and remove ---

  const setStatus = (ids: readonly ProductId[], status: Status): BulkResult =>
    x.data.transaction(() => {
      oneOf(STATUSES, status, "active", "status");
      const skipped: BulkResult["skipped"] = [];
      const done: ProductId[] = [];
      for (const productId of ids) {
        const row = stores.product.get(productId);
        if (row === undefined) {
          skipped.push({
            id: productId,
            code: "NOT_FOUND",
            reason: t.notFound,
          });
          continue;
        }
        if (row.status !== status)
          stores.product.update(productId, row.version as number, { status });
        done.push(productId);
      }
      if (done.length > 0)
        x.emit({
          type: "product.product.status_changed",
          productIds: done,
          status,
        });
      return { done: done.length, skipped };
    });

  /**
   * Removes the cards no hook refuses (the ledger keeps one with movements, documents, counts
   * or scans: make it passive instead), with their variants, units, barcodes, codes and what
   * suppliers call them. Each card on its own: one refused card does not keep the others.
   */
  const remove = (ids: readonly ProductId[]): BulkResult =>
    x.data.transaction(() => {
      const skipped: BulkResult["skipped"] = [];
      let done = 0;
      for (const productId of ids) {
        const row = stores.product.get(productId);
        if (row === undefined) {
          skipped.push({
            id: productId,
            code: "NOT_FOUND",
            reason: t.notFound,
          });
          continue;
        }
        const variants = variantRows(productId);
        const variantIds = variants.map((variant) => variant.id);
        const issues = x.collect("id", (refuse) => {
          x.emit({
            type: "product.product.removing",
            productId,
            code: row.code as string,
            variantIds,
            refuse,
          });
        });
        if (issues.length > 0) {
          skipped.push({
            id: productId,
            code: "CONFLICT",
            reason: (issues[0] as FieldIssue).message,
          });
          continue;
        }
        const removeAll = (
          rows: readonly Row[],
          store: typeof stores.variant
        ) => {
          for (const item of rows)
            store.remove(item.id as string, item.version as number);
        };
        // The card first: what goes after it went with it, and comes back with it.
        stores.product.remove(productId, row.version as number);
        for (const variantId of variantIds) {
          removeAll(
            stores.barcode.list({
              where: "variant_id = ?",
              params: [variantId],
            }),
            stores.barcode
          );
          removeAll(
            stores.supplierItem.list({
              where: "variant_id = ?",
              params: [variantId],
            }),
            stores.supplierItem
          );
        }
        for (const store of [
          stores.variant,
          stores.productUnit,
          stores.productAxis,
          stores.productCode,
          stores.flag,
        ])
          removeAll(
            store.list({ where: "product_id = ?", params: [productId] }),
            store
          );
        search.remove(productId);
        x.emit({ type: "product.product.removed", productId, variantIds });
        done += 1;
      }
      return { done, skipped };
    });

  /** Why a removed card cannot come back; null when it can. */
  const restoreRefusal = (
    row: Row,
    variants: readonly Row[],
    barcodes: readonly Row[]
  ): string | null => {
    if (variants.length === 0) return t.notRestorable;
    if (
      x.get(
        "SELECT 1 AS taken FROM product_product WHERE code_key = ? AND deleted_at IS NULL",
        row.code_key as string
      ) !== undefined
    )
      return t.codeTaken;
    if (stores.unit.get(row.base_unit_id as string) === undefined)
      return t.baseUnitMissing;
    for (const variant of variants) {
      if (
        x.get(
          "SELECT 1 AS taken FROM product_variant WHERE sku_key = ? AND deleted_at IS NULL",
          variant.sku_key as string
        ) !== undefined
      )
        return fillText(t.skuTaken, { sku: variant.sku as string });
      const owner = x.get<{ name: string }>(
        `SELECT p.name FROM product_variant v JOIN product_product p ON p.id = v.product_id
         WHERE v.scale_plu = ? AND v.deleted_at IS NULL`,
        variant.scale_plu as number | null
      );
      if (owner !== undefined)
        return fillText(t.scalePluTaken, {
          plu: variant.scale_plu as number,
          name: owner.name,
        });
    }
    for (const barcode of barcodes) {
      const owner = x.get<{ name: string }>(
        `SELECT p.name FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
         JOIN product_product p ON p.id = v.product_id
         WHERE b.code_key = ? AND b.deleted_at IS NULL`,
        barcode.code_key as string
      );
      if (owner !== undefined)
        return fillText(t.barcodeTaken, {
          code: barcode.code as string,
          name: owner.name,
        });
    }
    return null;
  };

  const restore = (ids: readonly ProductId[]): BulkResult =>
    x.data.transaction(() => {
      const skipped: BulkResult["skipped"] = [];
      let done = 0;
      for (const productId of ids) {
        const row = stores.product.get(productId, { deleted: true });
        if (row === undefined) {
          skipped.push({
            id: productId,
            code: "NOT_FOUND",
            reason: t.notFound,
          });
          continue;
        }
        if (row.deleted_at === null) {
          done += 1;
          continue;
        }
        const at = row.deleted_at as string;
        /** What went with the card: the file's clock gives each write a later instant. */
        const gone = (
          store: typeof stores.variant,
          column: "product_id" | "variant_id",
          owner: string
        ): Row[] =>
          store.list({
            deleted: "only",
            where: `${column} = ? AND deleted_at > ?`,
            params: [owner, at],
          });
        const bring = (rows: readonly Row[], store: typeof stores.variant) => {
          for (const item of rows)
            store.restore(item.id as string, item.version as number);
        };
        const variants = gone(stores.variant, "product_id", productId);
        const ofVariants = (store: typeof stores.variant): Row[] =>
          variants.flatMap((variant) =>
            gone(store, "variant_id", variant.id as string)
          );
        const barcodes = ofVariants(stores.barcode);
        const reason = restoreRefusal(row, variants, barcodes);
        if (reason !== null) {
          skipped.push({ id: productId, code: "CONFLICT", reason });
          continue;
        }
        const back = stores.product.restore(productId, row.version as number);
        if (
          back.group_id !== null &&
          stores.group.get(back.group_id as string) === undefined
        )
          stores.product.update(productId, back.version as number, {
            group_id: null,
          });
        bring(variants, stores.variant);
        bring(
          gone(stores.productUnit, "product_id", productId).filter(
            (unit) => stores.unit.get(unit.unit_id as string) !== undefined
          ),
          stores.productUnit
        );
        bring(barcodes, stores.barcode);
        for (const store of [
          stores.productAxis,
          stores.productCode,
          stores.flag,
        ])
          bring(gone(store, "product_id", productId), store);
        bring(
          ofVariants(stores.supplierItem).filter(
            (item) =>
              x.get(
                `SELECT 1 AS taken FROM product_supplier_item
                 WHERE ifnull(supplier_id, '') = ifnull(?, '') AND kind = ? AND code_key = ?
                   AND deleted_at IS NULL`,
                item.supplier_id as string | null,
                item.kind as string,
                item.code_key as string
              ) === undefined
          ),
          stores.supplierItem
        );
        search.index(productId);
        const variantIds = variants.map((variant) => variant.id as VariantId);
        for (const variantId of variantIds)
          x.emit({
            type: "product.variant.saved",
            productId,
            variantId,
            isNew: false,
          });
        x.emit({
          type: "product.product.saved",
          productId,
          isNew: false,
          variantIds,
        });
        done += 1;
      }
      return { done, skipped };
    });

  /**
   * The next code of a prefix: one after the highest number any card has or had under it (a
   * removed card's code is not given again), past a stock code another card's variant took.
   */
  const nextCodeOf = ({ prefix, width = 6 }: ProductCodeSeries): string => {
    const key = typeof prefix === "string" ? uniqueKey(prefix) : "";
    if (key === "")
      throw new TypeError("products.nextCode: prefix must be a non-empty text");
    if (!Number.isSafeInteger(width) || width < 1 || width > 15)
      throw new TypeError("products.nextCode: width is 1 to 15");
    // Among codes of one length the last by text is the highest number, so a step on
    // `product_product_code_length_idx` finds it for each length, however many cards there are.
    let last = 0;
    for (let digits = 1; digits <= 15; digits += 1) {
      const highest = x.get<{ number: number }>(
        `SELECT CAST(SUBSTR(code_key, ?2) AS INTEGER) AS number FROM product_product
         WHERE LENGTH(code_key) = ?1 AND code_key >= ?3 AND code_key < ?4
           AND SUBSTR(code_key, ?2) NOT GLOB '*[^0-9]*'
         ORDER BY code_key DESC LIMIT 1`,
        key.length + digits,
        key.length + 1,
        `${key}0`,
        `${key}:`
      );
      last = Math.max(last, highest?.number ?? 0);
    }
    for (let number = last + 1; ; number += 1) {
      const code = `${prefix.trim()}${String(number).padStart(width, "0")}`;
      const taken = x.get(
        "SELECT 1 AS taken FROM product_variant WHERE sku_key = ? AND deleted_at IS NULL",
        uniqueKey(code)
      );
      if (taken === undefined) return code;
    }
  };

  /** The next free product code (`U000001`): codes typed by hand may already hold a number. */
  const nextCode = (series?: ProductCodeSeries): string => {
    if (series !== undefined) return nextCodeOf(series);
    const format = {
      prefix: PRODUCT_CODE_SERIES.prefix,
      width: PRODUCT_CODE_SERIES.width,
    };
    const taken = (code: string): boolean =>
      x.get(
        "SELECT 1 AS taken FROM product_product WHERE code_key = ? AND deleted_at IS NULL",
        uniqueKey(code)
      ) !== undefined;
    let candidate = x.sequences.format(
      x.sequences.peek(PRODUCT_CODE_SERIES.key) + 1,
      format
    );
    for (let attempt = 0; attempt < 1000 && taken(candidate); attempt += 1) {
      x.sequences.next(PRODUCT_CODE_SERIES.key);
      candidate = x.sequences.format(
        x.sequences.peek(PRODUCT_CODE_SERIES.key) + 1,
        format
      );
    }
    return candidate;
  };

  return {
    get,
    list,
    flags,
    save,
    setStatus,
    remove,
    restore,
    nextCode,
    variantRows,
  };
};

export { createProducts, toVariant };
export type { ProductsPart, ProductUnitId, VariantRow };
