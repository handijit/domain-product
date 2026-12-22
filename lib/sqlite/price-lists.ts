import {
  isCalendarDate,
  isId,
  searchWords,
  uniqueKey,
} from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { sortKeyTr } from "@handijitcom/tr";
import type { Pct2, Price4, Qty4 } from "@handijitcom/decimal";

import { invalidFields } from "@handijitcom/domain-product";
import type {
  PriceList,
  PriceListId,
  PriceListInput,
  PriceListLine,
  PriceListLineId,
  PriceListLineInput,
  PriceListListInput,
  PriceResolution,
  PriceResolveInput,
  ProductId,
} from "@handijitcom/domain-product";

import { bool } from "./context";
import type { Internals } from "./context";

// Price lists and the resolution of a line's price (the bookkeeping engine's contract §3.3,
// §4 `catalog.priceList`, §5 `catalog.resolvePrice`, §7.3). A list has a currency, a VAT basis
// and the days it holds; a line is a product's price per base unit on it from a least quantity,
// with a discount and its own days within the list's. Nothing here reads another package's
// table: the account's list and discount are the caller's to pass.

/** At most this many characters in a list's name (the engine's record rule). */
const MAX_NAME = 80;

/** Price lists, their lines and the resolution of a price (`priceLists`). */
type PriceListsPart = {
  /** Live lists in Turkish order of their names, optionally by words or by a day they hold. */
  readonly list: (input?: PriceListListInput) => PriceList[];
  /** A live list; null when there is none. */
  readonly get: (priceListId: PriceListId) => PriceList | null;
  /** Adds (`id: null`) or changes a list; answers its id. Every refusal at once (`INVALID`). */
  readonly save: (input: PriceListInput) => PriceListId;
  /** Removes a list with its lines. */
  readonly remove: (priceListId: PriceListId) => void;
  /** Brings a removed list back with the lines that went with it, while its name is free. */
  readonly restore: (priceListId: PriceListId) => void;
  /**
   * A list's live lines on live products, by product (Turkish order of the name), least quantity
   * and first day; optionally one product's.
   */
  readonly lines: (
    priceListId: PriceListId,
    options?: { productId?: ProductId | null }
  ) => PriceListLine[];
  /** Adds (`id: null`) or changes a line; answers its id. Every refusal at once (`INVALID`). */
  readonly saveLine: (input: PriceListLineInput) => PriceListLineId;
  readonly removeLine: (lineId: PriceListLineId) => void;
  /**
   * A line's price: the document's list, then the account's, then the card. On a list, the line
   * of the product that holds on the day (the list's days and its own) with the largest least
   * quantity not above the quantity; of two (days that a merge made overlap), the one that began
   * later. The card gives its variant's sale price. The account's discount follows the line's.
   */
  readonly resolve: (input: PriceResolveInput) => PriceResolution;
};

type ListRow = {
  id: string;
  version: number;
  name: string;
  currency: string;
  vat_inclusive: number;
  valid_from: string | null;
  valid_to: string | null;
  line_count: number;
};

type LineRow = {
  id: string;
  version: number;
  price_list_id: string;
  product_id: string;
  code: string;
  name: string;
  price: number;
  min_quantity: number;
  discount_rate: number;
  valid_from: string | null;
  valid_to: string | null;
};

const toList = (row: ListRow): PriceList => ({
  id: row.id,
  version: row.version,
  name: row.name,
  currency: row.currency,
  pricesIncludeVat: bool(row.vat_inclusive),
  validFrom: row.valid_from,
  validTo: row.valid_to,
  lineCount: row.line_count,
});

const toLine = (row: LineRow): PriceListLine => ({
  id: row.id,
  version: row.version,
  priceListId: row.price_list_id,
  productId: row.product_id,
  productCode: row.code,
  productName: row.name,
  price: row.price as Price4,
  minQuantity: row.min_quantity as Qty4,
  discountRate: row.discount_rate as Pct2,
  validFrom: row.valid_from,
  validTo: row.valid_to,
});

/** A list's or a line's day: null for none, false for anything but a real `YYYY-MM-DD`. */
const dayOf = (value: unknown): string | null | false =>
  value === undefined || value === null || value === ""
    ? null
    : isCalendarDate(value)
      ? value
      : false;

/** Whether two day ranges (null: open) share a day. */
const overlaps = (
  a: { from: string | null; to: string | null },
  b: { from: string | null; to: string | null }
): boolean =>
  (a.from === null || b.to === null || a.from <= b.to) &&
  (b.from === null || a.to === null || b.from <= a.to);

/** The SQL that a row's own days (`alias.valid_from`, `alias.valid_to`) hold on `?`. */
const holdsOn = (alias: string): string =>
  `(${alias}.valid_from IS NULL OR ${alias}.valid_from <= ?) AND (${alias}.valid_to IS NULL OR ${alias}.valid_to >= ?)`;

const LIST_COLUMNS = `l.id, l.version, l.name, l.currency, l.vat_inclusive, l.valid_from, l.valid_to,
  (SELECT COUNT(*) FROM product_price_list_line pl JOIN product_product p ON p.id = pl.product_id
    WHERE pl.price_list_id = l.id AND pl.deleted_at IS NULL AND p.deleted_at IS NULL) AS line_count`;

const createPriceLists = (x: Internals): PriceListsPart => {
  const { texts, stores } = x;
  const t = texts.priceLists;

  const refuse = (issues: readonly FieldIssue[]): void => {
    if (issues.length > 0) throw invalidFields(issues, t.saveFailed);
  };

  // ------------------------------------------------------------------------------ lists ---

  const list = (input: PriceListListInput = {}): PriceList[] => {
    const where = ["l.deleted_at IS NULL"];
    const params: SqlValue[] = [];
    for (const word of searchWords(input.query ?? "", 8)) {
      where.push("(' ' || l.search) LIKE ?");
      params.push(`% ${word}%`);
    }
    if (input.activeOn !== undefined && input.activeOn !== null) {
      if (!isCalendarDate(input.activeOn))
        throw new TypeError(
          "priceLists.list: activeOn must be a YYYY-MM-DD day"
        );
      where.push(holdsOn("l"));
      params.push(input.activeOn, input.activeOn);
    }
    return x
      .all<ListRow>(
        `SELECT ${LIST_COLUMNS} FROM product_price_list l WHERE ${where.join(" AND ")}
         ORDER BY l.name_sort, l.id`,
        ...params
      )
      .map(toList);
  };

  const get = (priceListId: PriceListId): PriceList | null => {
    const row = x.get<ListRow>(
      `SELECT ${LIST_COLUMNS} FROM product_price_list l WHERE l.id = ? AND l.deleted_at IS NULL`,
      priceListId
    );
    return row === undefined ? null : toList(row);
  };

  const save = (input: PriceListInput): PriceListId => {
    if (typeof input !== "object" || input === null)
      throw new TypeError("priceLists.save: the input must be an object");
    if (input.id !== null && !isId(input.id))
      throw new TypeError(
        "priceLists.save: id must be a price list id or null"
      );
    if (typeof input.name !== "string" || typeof input.currency !== "string")
      throw new TypeError("priceLists.save: name and currency must be strings");
    if (
      input.pricesIncludeVat !== undefined &&
      typeof input.pricesIncludeVat !== "boolean"
    )
      throw new TypeError(
        "priceLists.save: pricesIncludeVat must be a boolean"
      );
    return x.data.transaction(() => {
      const before = input.id === null ? null : get(input.id);
      if (input.id !== null && before === null) x.fail("NOT_FOUND", t.notFound);
      const issues: FieldIssue[] = [];
      const add = (field: string, message: string): void => {
        issues.push({ field, message });
      };
      const name = input.name.trim();
      const key = uniqueKey(name);
      if (name === "") add("name", t.nameRequired);
      else if (name.length > MAX_NAME) add("name", t.nameTooLong);
      else if (
        x.get(
          "SELECT 1 AS taken FROM product_price_list WHERE name_key = ? AND deleted_at IS NULL AND id IS NOT ?",
          key,
          input.id
        ) !== undefined
      )
        add("name", t.nameTaken);
      const currency = input.currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) add("currency", t.currencyInvalid);
      else if (
        before !== null &&
        before.currency !== currency &&
        before.lineCount > 0
      )
        add("currency", t.currencyLocked);
      const validFrom = dayOf(input.validFrom);
      const validTo = dayOf(input.validTo);
      if (validFrom === false) add("validFrom", t.dateInvalid);
      if (validTo === false) add("validTo", t.dateInvalid);
      if (
        typeof validFrom === "string" &&
        typeof validTo === "string" &&
        validTo < validFrom
      )
        add("validTo", t.rangeInvalid);
      refuse(issues);
      const values = {
        name,
        name_key: key,
        name_sort: sortKeyTr(name),
        currency,
        vat_inclusive:
          input.pricesIncludeVat ?? before?.pricesIncludeVat ?? false,
        valid_from: validFrom as string | null,
        valid_to: validTo as string | null,
      };
      if (before === null)
        return stores.priceList.insert(values).id as PriceListId;
      stores.priceList.update(
        before.id,
        x.versionOf(stores.priceList.require(before.id), input.version),
        values
      );
      return before.id;
    });
  };

  const remove = (priceListId: PriceListId): void =>
    x.data.transaction(() => {
      const row = stores.priceList.get(priceListId);
      if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
      // The list first: what goes after it went with it, and comes back with it.
      stores.priceList.remove(priceListId, row.version as number);
      for (const line of stores.priceListLine.list({
        where: "price_list_id = ?",
        params: [priceListId],
      }))
        stores.priceListLine.remove(line.id as string, line.version as number);
    });

  const restore = (priceListId: PriceListId): void =>
    x.data.transaction(() => {
      const row = stores.priceList.get(priceListId, { deleted: true });
      if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
      if (row.deleted_at === null) return;
      if (
        x.get(
          "SELECT 1 AS taken FROM product_price_list WHERE name_key = ? AND deleted_at IS NULL",
          row.name_key as string
        ) !== undefined
      )
        x.fail("CONFLICT", t.nameTaken, "name");
      stores.priceList.restore(priceListId, row.version as number);
      // The file's clock gives each write a later instant.
      for (const line of stores.priceListLine.list({
        deleted: "only",
        where: "price_list_id = ? AND deleted_at > ?",
        params: [priceListId, row.deleted_at as string],
      }))
        stores.priceListLine.restore(line.id as string, line.version as number);
    });

  // ------------------------------------------------------------------------------ lines ---

  const LINE_SELECT = `SELECT pl.id, pl.version, pl.price_list_id, pl.product_id, p.code, p.name, pl.price,
      pl.min_quantity, pl.discount_rate, pl.valid_from, pl.valid_to
    FROM product_price_list_line pl JOIN product_product p ON p.id = pl.product_id`;

  const lines = (
    priceListId: PriceListId,
    options: { productId?: ProductId | null } = {}
  ): PriceListLine[] => {
    const productId = options.productId ?? null;
    return x
      .all<LineRow>(
        `${LINE_SELECT}
         WHERE pl.price_list_id = ? AND pl.deleted_at IS NULL AND p.deleted_at IS NULL
           AND (? IS NULL OR pl.product_id = ?)
         ORDER BY p.name_sort, p.id, pl.min_quantity, ifnull(pl.valid_from, ''), pl.id`,
        priceListId,
        productId,
        productId
      )
      .map(toLine);
  };

  const saveLine = (input: PriceListLineInput): PriceListLineId => {
    if (typeof input !== "object" || input === null)
      throw new TypeError("priceLists.saveLine: the input must be an object");
    if (input.id !== null && !isId(input.id))
      throw new TypeError(
        "priceLists.saveLine: id must be a price list line id or null"
      );
    return x.data.transaction(() => {
      const before =
        input.id === null ? undefined : stores.priceListLine.get(input.id);
      if (
        input.id !== null &&
        (before === undefined || before.price_list_id !== input.priceListId)
      )
        x.fail("NOT_FOUND", t.lineNotFound);
      if (stores.priceList.get(input.priceListId) === undefined)
        x.fail("NOT_FOUND", t.notFound);
      const issues: FieldIssue[] = [];
      const add = (field: string, message: string): void => {
        issues.push({ field, message });
      };
      const whole = (value: unknown, max = Number.MAX_SAFE_INTEGER): boolean =>
        Number.isSafeInteger(value) &&
        (value as number) >= 0 &&
        (value as number) <= max;
      const minQuantity = input.minQuantity ?? 0;
      const discountRate = input.discountRate ?? 0;
      if (stores.product.get(input.productId) === undefined)
        add("productId", t.productMissing);
      if (!whole(input.price)) add("price", t.priceInvalid);
      if (!whole(minQuantity)) add("minQuantity", t.minQuantityInvalid);
      if (!whole(discountRate, 10_000)) add("discountRate", t.discountInvalid);
      const validFrom = dayOf(input.validFrom);
      const validTo = dayOf(input.validTo);
      if (validFrom === false) add("validFrom", t.dateInvalid);
      if (validTo === false) add("validTo", t.dateInvalid);
      const datesFit = validFrom !== false && validTo !== false;
      if (
        datesFit &&
        validFrom !== null &&
        validTo !== null &&
        validTo < validFrom
      )
        add("validTo", t.rangeInvalid);
      else if (datesFit && issues.length === 0) {
        const range = { from: validFrom, to: validTo };
        const clash = x
          .all<{ valid_from: string | null; valid_to: string | null }>(
            `SELECT valid_from, valid_to FROM product_price_list_line
             WHERE price_list_id = ? AND product_id = ? AND min_quantity = ? AND deleted_at IS NULL
               AND id IS NOT ?`,
            input.priceListId,
            input.productId,
            minQuantity,
            input.id
          )
          .some((row) =>
            overlaps(range, { from: row.valid_from, to: row.valid_to })
          );
        if (clash) add("validFrom", t.lineOverlap);
      }
      refuse(issues);
      const values = {
        price_list_id: input.priceListId,
        product_id: input.productId,
        price: input.price,
        min_quantity: minQuantity,
        discount_rate: discountRate,
        valid_from: validFrom as string | null,
        valid_to: validTo as string | null,
      };
      if (before === undefined)
        return stores.priceListLine.insert(values).id as PriceListLineId;
      const id = before.id as PriceListLineId;
      stores.priceListLine.update(
        id,
        x.versionOf(before, input.version),
        values
      );
      return id;
    });
  };

  const removeLine = (lineId: PriceListLineId): void =>
    x.data.transaction(() => {
      const row = stores.priceListLine.get(lineId);
      if (row === undefined) return x.fail("NOT_FOUND", t.lineNotFound);
      stores.priceListLine.remove(lineId, row.version as number);
    });

  // ---------------------------------------------------------------------------- resolve ---

  const resolve = (input: PriceResolveInput): PriceResolution => {
    if (typeof input !== "object" || input === null)
      throw new TypeError("priceLists.resolve: the input must be an object");
    if (!isCalendarDate(input.date))
      throw new TypeError("priceLists.resolve: date must be a YYYY-MM-DD day");
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 0)
      throw new TypeError(
        "priceLists.resolve: quantity must be a whole Qty4 of at least 0"
      );
    const accountDiscount = input.accountDiscountRate ?? 0;
    if (
      !Number.isSafeInteger(accountDiscount) ||
      accountDiscount < 0 ||
      accountDiscount > 10_000
    )
      throw new TypeError(
        "priceLists.resolve: accountDiscountRate must be a Pct2 from 0 to 10000"
      );
    const product = x.get<{
      currency: string;
      vat_inclusive: number;
    }>(
      "SELECT currency, vat_inclusive FROM product_product WHERE id = ? AND deleted_at IS NULL",
      input.productId
    );
    if (product === undefined) return x.fail("NOT_FOUND", t.productMissing);
    const discounts = (lineRate: number): Pct2[] =>
      [lineRate, accountDiscount].filter((rate) => rate > 0) as Pct2[];

    const candidates = [input.priceListId, input.accountPriceListId].filter(
      (id, index, all): id is PriceListId =>
        typeof id === "string" && all.indexOf(id) === index
    );
    for (const priceListId of candidates) {
      const line = x.get<{
        id: string;
        price: number;
        min_quantity: number;
        discount_rate: number;
        currency: string;
        vat_inclusive: number;
      }>(
        `SELECT pl.id, pl.price, pl.min_quantity, pl.discount_rate, l.currency, l.vat_inclusive
         FROM product_price_list_line pl JOIN product_price_list l ON l.id = pl.price_list_id
         WHERE pl.price_list_id = ? AND pl.product_id = ? AND pl.deleted_at IS NULL AND l.deleted_at IS NULL
           AND pl.min_quantity <= ? AND ${holdsOn("l")} AND ${holdsOn("pl")}
         ORDER BY pl.min_quantity DESC, ifnull(pl.valid_from, '') DESC, pl.id DESC
         LIMIT 1`,
        priceListId,
        input.productId,
        input.quantity,
        input.date,
        input.date,
        input.date,
        input.date
      );
      if (line !== undefined)
        return {
          price: line.price as Price4,
          currency: line.currency,
          priceIncludesVat: bool(line.vat_inclusive),
          discountRates: discounts(line.discount_rate),
          source: "price_list",
          priceListId,
          lineId: line.id,
          minQuantity: line.min_quantity as Qty4,
        };
    }

    const variants = x.all<{ id: string; sale_price: number | null }>(
      `SELECT id, sale_price FROM product_variant WHERE product_id = ? AND deleted_at IS NULL
       ORDER BY sort, created_at, id`,
      input.productId
    );
    const variant =
      input.variantId === undefined || input.variantId === null
        ? variants.length === 1
          ? variants[0]
          : undefined
        : variants.find((row) => row.id === input.variantId);
    if (
      input.variantId !== undefined &&
      input.variantId !== null &&
      variant === undefined
    )
      return x.fail("NOT_FOUND", t.productMissing);
    const price = variant?.sale_price ?? null;
    return {
      price: price as Price4 | null,
      currency: product.currency,
      priceIncludesVat: bool(product.vat_inclusive),
      discountRates: discounts(0),
      source: price === null ? "none" : "card",
      priceListId: null,
      lineId: null,
      minQuantity: null,
    };
  };

  return {
    list,
    get,
    save,
    remove,
    restore,
    lines,
    saveLine,
    removeLine,
    resolve,
  };
};

export { createPriceLists };
export type { PriceListsPart };
