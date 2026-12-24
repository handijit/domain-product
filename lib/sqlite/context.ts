import type { FieldIssue, Row } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  Sequences,
  SqlConnection,
  SqlValue,
  Store,
} from "@handijitcom/data/sqlite";

import {
  invalidFields,
  mergeProductTexts,
  PART_QUALITY_CLASSES,
  PRODUCT_CODE_KINDS,
  SERIAL_FORMATS,
  ProductError,
} from "@handijitcom/domain-product";
import type {
  ProductErrorCode,
  ProductEvent,
  ProductTextOverrides,
  ProductTexts,
} from "@handijitcom/domain-product";

import { PRODUCT_TABLES } from "./tables";
import { createVatResolver } from "./vat";
import type { VatResolver, VatSources } from "./vat";

/** Options of `createProductService`; `companyRate` is required, as every card may be without a rate. */
type ProductServiceOptions = VatSources & {
  /**
   * Told of every write inside its transaction (`@handijitcom/engine-kit`'s `events.emit` fits):
   * the stock ledger refuses a removal or a change through `refuse`, and follows the card.
   */
  onEvent?: (event: ProductEvent) => void;
  /** The program's words over `PRODUCT_TEXTS`. */
  texts?: ProductTextOverrides;
  /**
   * Product code kinds a sector package adds to `PRODUCT_CODE_KINDS` (motor §4.13: a vehicle
   * fitment, an equivalence group): lower-case letters, digits and `_`, starting with a letter,
   * at most 40 characters. The column has no CHECK, so a new kind needs no migration.
   */
  codeKinds?: readonly string[];
  /**
   * Serial number formats a sector package adds to `SERIAL_FORMATS` (a chassis number, an engine
   * number), by name; `@handijitcom/domain-stock`'s `serialFormats` gives each one its check.
   */
  serialFormats?: readonly string[];
  /**
   * Part quality classes a sector package adds to `PART_QUALITY_CLASSES` (a service pack, a used
   * part), by name. The column has no CHECK, so a new class needs no migration.
   */
  qualityClasses?: readonly string[];
  /**
   * The names the program marks cards with (`alcohol`, `tobacco`, `cold_chain`), none by default:
   * a card is saved with, and listed by, only these. The column has no CHECK, so a new one needs
   * no migration.
   */
  flags?: readonly string[];
};

/** A name a sector package gives a kind or a format. */
const LIST_NAME = /^[a-z][a-z0-9_]{0,39}$/;

/** A built-in list with a sector package's additions, each checked once. */
const extendList = (
  builtIn: readonly string[],
  added: readonly string[] | undefined,
  what: string
): readonly string[] => {
  if (added === undefined) return builtIn;
  if (!Array.isArray(added))
    throw new TypeError(`createProductService: ${what} must be a list`);
  const all = [...builtIn];
  for (const name of added as readonly unknown[]) {
    if (typeof name !== "string" || !LIST_NAME.test(name))
      throw new TypeError(
        `createProductService: ${what} holds lower-case names of letters, digits and _, received ${JSON.stringify(name)}`
      );
    if (all.includes(name))
      throw new TypeError(
        `createProductService: ${what} has "${name}" twice (or a built-in one)`
      );
    all.push(name);
  }
  return Object.freeze(all);
};

/** What every part of the service shares. */
type Internals = {
  readonly data: DataContext;
  readonly db: SqlConnection;
  readonly texts: ProductTexts;
  /** `PRODUCT_CODE_KINDS` with the sector package's additions. */
  readonly codeKinds: readonly string[];
  /** `SERIAL_FORMATS` with the sector package's additions. */
  readonly serialFormats: readonly string[];
  /** `PART_QUALITY_CLASSES` with the sector package's additions. */
  readonly qualityClasses: readonly string[];
  /** The program's flags. */
  readonly flags: readonly string[];
  readonly sequences: Sequences;
  readonly stores: {
    readonly unit: Store;
    readonly group: Store;
    readonly axis: Store;
    readonly axisValue: Store;
    readonly product: Store;
    readonly productAxis: Store;
    readonly variant: Store;
    readonly productUnit: Store;
    readonly barcode: Store;
    readonly productCode: Store;
    readonly component: Store;
    readonly flag: Store;
    readonly barcodeRule: Store;
    readonly supplierItem: Store;
    readonly unitAlias: Store;
    readonly priceList: Store;
    readonly priceListLine: Store;
  };
  /** The rate a card's new line takes. */
  readonly vat: VatResolver;
  readonly emit: (event: ProductEvent) => void;
  /** One row of a query, or undefined. */
  readonly get: <T>(sql: string, ...params: SqlValue[]) => T | undefined;
  /** Every row of a query. */
  readonly all: <T>(sql: string, ...params: SqlValue[]) => T[];
  /** A refusal with its sentence. */
  readonly fail: (
    code: ProductErrorCode,
    message: string,
    field?: string
  ) => never;
  /**
   * Runs `ask` with a `refuse` that collects; answers the refusals as field issues
   * (`fallbackField` for one that names none).
   */
  readonly collect: (
    fallbackField: string,
    ask: (refuse: (message: string, field?: string) => void) => void
  ) => FieldIssue[];
  /** Throws the collected issues as one `INVALID`, when there are any. */
  readonly refuseAll: (issues: readonly FieldIssue[]) => void;
  /** The row's current version, or the one the caller gave (the optimistic lock). */
  readonly versionOf: (row: Row, given: number | undefined) => number;
  /**
   * Moves a card's version after a write changed only its parts (variants, units, barcodes,
   * codes, axes), so a card read before is refused instead of writing over them.
   */
  readonly touch: (productId: string) => void;
};

const makeInternals = (
  data: DataContext,
  options: ProductServiceOptions
): Internals => {
  if (
    typeof (options as Partial<ProductServiceOptions>).companyRate !==
    "function"
  )
    throw new TypeError(
      "createProductService: companyRate is required: () => the company's VAT rate, null for a program without VAT"
    );
  const texts = mergeProductTexts(options.texts);
  const { db } = data;
  const store = (table: keyof typeof PRODUCT_TABLES): Store =>
    createStore(data, PRODUCT_TABLES[table]);
  const fail = (
    code: ProductErrorCode,
    message: string,
    field?: string
  ): never => {
    throw new ProductError(message, code, {
      fields: field === undefined ? [] : [{ field, message }],
    });
  };
  const products = store("product");
  return {
    data,
    db,
    texts,
    codeKinds: extendList(PRODUCT_CODE_KINDS, options.codeKinds, "codeKinds"),
    serialFormats: extendList(
      SERIAL_FORMATS,
      options.serialFormats,
      "serialFormats"
    ),
    qualityClasses: extendList(
      PART_QUALITY_CLASSES,
      options.qualityClasses,
      "qualityClasses"
    ),
    flags: extendList([], options.flags, "flags"),
    sequences: createSequences(data),
    stores: {
      unit: store("unit"),
      group: store("group"),
      axis: store("axis"),
      axisValue: store("axisValue"),
      product: products,
      productAxis: store("productAxis"),
      variant: store("variant"),
      productUnit: store("productUnit"),
      barcode: store("barcode"),
      productCode: store("productCode"),
      component: store("component"),
      flag: store("flag"),
      barcodeRule: store("barcodeRule"),
      supplierItem: store("supplierItem"),
      unitAlias: store("unitAlias"),
      priceList: store("priceList"),
      priceListLine: store("priceListLine"),
    },
    vat: createVatResolver(db, options),
    emit: (event) => options.onEvent?.(event),
    get: <T>(sql: string, ...params: SqlValue[]) =>
      db.prepare(sql).get(...params) as T | undefined,
    all: <T>(sql: string, ...params: SqlValue[]) =>
      db.prepare(sql).all(...params) as T[],
    fail,
    collect: (fallbackField, ask) => {
      const issues: FieldIssue[] = [];
      ask((message, field) => {
        issues.push({ field: field ?? fallbackField, message });
      });
      return issues;
    },
    refuseAll: (issues) => {
      if (issues.length > 0)
        throw invalidFields(issues, texts.products.saveFailed);
    },
    versionOf: (row, given) => given ?? (row.version as number),
    touch: (productId) => {
      const row = products.get(productId);
      // A card another file's merge removed has no lock left to move.
      if (row === undefined) return;
      products.update(productId, row.version as number, {
        parts_changes: (row.parts_changes as number) + 1,
      });
    },
  };
};

/** A code of `digits` digits, null for none (null or blank), false for any other text. */
const codeOf = (
  value: unknown,
  digits: number,
  what: string
): string | null | false | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string")
    throw new TypeError(`${what} must be a string`);
  const code = value.trim();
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

/** SQLite's 0 and 1 as a boolean. */
const bool = (value: unknown): boolean => value === 1;

/** Whether a value is a plain JSON object (not null, not an array). */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A JSON text's value, or undefined when it does not parse. */
const parseJson = (text: unknown): unknown => {
  if (typeof text !== "string") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/** Whether a text is a JSON object (a custom-values column). */
const isJsonObject = (text: unknown): boolean => isPlainObject(parseJson(text));

/** A JSON object of text values (an axis-values column); anything else reads as empty. */
const parseValues = (json: string): Record<string, string> => {
  const value = parseJson(json);
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  );
};

export { bool, codeOf, rateOf, isJsonObject, makeInternals, parseValues };
export type { Internals, ProductServiceOptions };
