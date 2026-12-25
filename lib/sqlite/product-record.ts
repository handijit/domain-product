import type { FieldIssue } from "@handijitcom/data";
import { searchText, uniqueKey } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";

import {
  isProductError,
  mergeProductTexts,
  PRODUCT_KINDS,
  ProductError,
  STOCKLESS_KINDS,
} from "@handijitcom/domain-product";
import type {
  BarcodeInput,
  GroupId,
  ProductComponent,
  ProductDetail,
  ProductErrorCode,
  ProductId,
  ProductInput,
  ProductKind,
  ProductSort,
  ProductTextOverrides,
  UnitId,
} from "@handijitcom/domain-product";

import type { ProductService } from "./service";

/** A card as its record answers it (`@handijitcom/engine-kit`'s `RecordServiceRow`). */
type ProductRecordRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};

/** A list request (`RecordServiceQuery`). */
type ProductRecordQuery = {
  readonly search: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly sort: {
    readonly field: string;
    readonly direction: "asc" | "desc";
  };
  readonly offset: number;
  readonly limit: number;
};

/** A checked save (`RecordServiceSave`). */
type ProductRecordSave = {
  readonly id: string | null;
  readonly version: number | null;
  readonly values: Readonly<Record<string, unknown>>;
};

/** The product card as `@handijitcom/engine-kit`'s `RecordService`: `serviceRecordOps` takes it. */
type ProductRecord = {
  readonly list: (query: ProductRecordQuery) => {
    readonly rows: readonly ProductRecordRow[];
    readonly total: number;
  };
  readonly get: (id: string) => ProductRecordRow | null;
  /**
   * The live cards whose name, code or shown barcode is `value` as `uniqueKey` compares it, found
   * by an index; undefined for another field. An import asks it for every row.
   */
  readonly find: (
    field: string,
    value: string
  ) => readonly string[] | undefined;
  readonly save: (
    save: ProductRecordSave,
    previous: ProductRecordRow | null
  ) => string;
  readonly remove: (item: {
    readonly id: string;
    readonly version: number;
  }) => void;
  readonly restore: (item: {
    readonly id: string;
    readonly version: number;
  }) => ProductRecordRow;
  readonly undoInsert: (item: {
    readonly id: string;
    readonly version: number;
  }) => void;
};

/** A save as the engine's own fields see it. */
type ProductRecordChange = {
  /** A field after the save: the value given, else the stored row's, else null. */
  readonly value: (field: string) => unknown;
  /** Only the fields the save gives. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The card before the save; null for a new one. */
  readonly card: ProductDetail | null;
};

/** The engine's own fields of the record, kept on the card or in a table of its own. */
type ProductRecordExtra = {
  /** The engine's fields of a row, over the package's. */
  readonly read?: (card: ProductDetail) => Readonly<Record<string, unknown>>;
  /**
   * The card as it is written, with what the engine's fields put on it (codes, a quality class,
   * expiry, more barcodes, units or variants). A new card's variant has the key `default`.
   */
  readonly input?: (
    draft: ProductInput,
    change: ProductRecordChange
  ) => ProductInput;
  /** Writes the engine's side row or opening stock, in the save's transaction. */
  readonly save?: (productId: ProductId, change: ProductRecordChange) => void;
  /**
   * Takes back what `save` wrote beside a card an import added, before the card goes. The card
   * still stays when a hook refuses its removal.
   */
  readonly undoInsert?: (productId: ProductId) => void;
  /** Brings back what the engine keeps beside a card, after the card came. */
  readonly restore?: (productId: ProductId) => void;
  /**
   * The cards the engine's own filters leave (below the critical level), as ids; null when none
   * of them is on.
   */
  readonly filter?: (
    filters: Readonly<Record<string, unknown>>
  ) => readonly ProductId[] | null;
};

type ProductRecordOptions = {
  /**
   * The kinds of card the record serves; another kind's card is not there for it. The first is a
   * new card's when the record has no `kind` field. Default every kind.
   */
  readonly kinds?: readonly ProductKind[];
  /**
   * The prefix of the codes the record makes (`P-` → `P-000124`), or the prefix of one save (a
   * service or a package). Default the file's own series (`U000001`).
   */
  readonly codePrefix?: string | ((change: ProductRecordChange) => string);
  /**
   * Whether the record's prices include VAT: written on a new card and whenever a save gives a
   * price. Default true for a record of services and labour only; otherwise the card keeps its
   * own (a new card's do not).
   */
  readonly priceIncludesVat?: boolean;
  /** What is in stock of each card (`Qty4`), of those asked; a card left out has 0. */
  readonly onHand?: (
    productIds: readonly ProductId[]
  ) => ReadonlyMap<string, number>;
  readonly extra?: ProductRecordExtra;
  /** The program's words over `PRODUCT_TEXTS`, as `createProductService` takes them. */
  readonly texts?: ProductTextOverrides;
};

const SORTS: ReadonlyMap<string, ProductSort> = new Map([
  ["code", "code"],
  ["name", "name"],
  ["sale_price", "price"],
]);

/** The record's field of each card field a refusal names. */
const FIELD_OF: ReadonlyMap<string, string> = new Map([
  ["baseUnitId", "unit"],
  ["groupId", "group"],
  ["vatRate", "vat_rate"],
  ["workType", "work_type"],
  ["workHours", "work_hours"],
]);
const VARIANT_FIELDS: readonly (readonly [suffix: string, field: string])[] = [
  [".sku", "code"],
  [".salePrice", "sale_price"],
  [".purchasePrice", "purchase_price"],
];

const recordField = (field: string): string => {
  if (field.startsWith("barcodes")) return "barcode";
  if (field.startsWith("components")) return "components";
  if (field.startsWith("variants."))
    return (
      VARIANT_FIELDS.find(([suffix]) => field.endsWith(suffix))?.[1] ?? field
    );
  return FIELD_OF.get(field) ?? field;
};

/** A card's refusal with the record's field names, each field and sentence once. */
const asRecordRefusal = (error: unknown): unknown => {
  if (!isProductError(error) || error.fields.length === 0) return error;
  const fields: FieldIssue[] = [];
  for (const issue of error.fields) {
    const field = recordField(issue.field);
    // A taken code is refused twice, as the card's and as its variant's stock code.
    if (field === "code" && fields.some((each) => each.field === field))
      continue;
    fields.push({ field, message: issue.message });
  }
  return new ProductError(error.message, error.code, {
    fields,
    details: error.details,
    cause: error,
  });
};

const idOf = ({ id }: { readonly id: string }): string => id;

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : "";

const listOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? (value as string[]) : [];

const isStockless = (kind: string): boolean =>
  (STOCKLESS_KINDS as readonly string[]).includes(kind);

type FirstVariant = ProductDetail["variants"][number];

const firstVariant = (card: ProductDetail): FirstVariant =>
  card.variants[0] as FirstVariant;

/** The barcode the record shows: the first variant's first one in the base unit. */
const ownBarcode = (
  card: ProductDetail
): ProductDetail["barcodes"][number] | undefined => {
  const { key } = firstVariant(card);
  return card.barcodes.find(
    (barcode) => barcode.variantKey === key && barcode.unitId === null
  );
};

/** The card's barcodes with the form's in the place of the one it showed; the others stay. */
const barcodesOf = (
  card: ProductDetail | null,
  given: unknown
): readonly BarcodeInput[] => {
  const code = textOf(given).trim();
  const kept = card?.barcodes ?? [];
  const own = card === null ? undefined : ownBarcode(card);
  if (code === (own?.code ?? "")) return kept;
  const rest = kept.filter((barcode) => barcode !== own);
  return code === ""
    ? rest
    : [
        {
          code,
          variantKey: card === null ? "default" : firstVariant(card).key,
          ...(own === undefined ? {} : { replaces: own.code }),
        },
        ...rest,
      ];
};

/**
 * The product card as a record of an engine (`catalog.product`, `catalog.service`): what
 * `@handijitcom/engine-kit`'s `serviceRecordOps` needs to list, read, save, remove, import and
 * export it, over `createProductService`'s service. `PRODUCT_FIELDS` has the fields; a
 * definition takes the ones it shows, and a save that leaves a field out keeps the card's.
 *
 * The record shows one variant, the card's first: its prices and its first base-unit barcode. A
 * card with more variants, barcodes, units or codes is written back with all of them as they are.
 */
const productRecord = (
  context: DataContext,
  service: ProductService,
  {
    kinds = PRODUCT_KINDS,
    codePrefix,
    priceIncludesVat,
    onHand,
    extra = {},
    texts: overrides,
  }: ProductRecordOptions = {}
): ProductRecord => {
  const [firstKind] = kinds;
  if (firstKind === undefined)
    throw new TypeError("productRecord: kinds must name a kind");
  const texts = mergeProductTexts(overrides).products;
  const { db } = context;
  const withVat = priceIncludesVat ?? (kinds.every(isStockless) || undefined);

  const refuse = (
    code: ProductErrorCode,
    message: string,
    reason: string,
    field?: string
  ): never => {
    throw new ProductError(message, code, {
      fields: field === undefined ? [] : [{ field, message }],
      details: { reason },
    });
  };

  const partsOf = (components: readonly ProductComponent[]) =>
    components.map(({ productId, quantity }) => {
      // A removed part's card is still there to name it.
      const part = db
        .prepare(
          `SELECT p.code, p.name, p.status, p.deleted_at, u.symbol AS unit
           FROM product_product p JOIN product_unit u ON u.id = p.base_unit_id WHERE p.id = ?`
        )
        .get(productId) as {
        code: string;
        name: string;
        status: string;
        deleted_at: string | null;
        unit: string;
      };
      return {
        product: productId,
        code: part.code,
        name: part.name,
        unit: part.unit,
        quantity,
        is_gone: part.deleted_at !== null || part.status !== "active",
      };
    });

  const symbolOf = (unitId: UnitId): string =>
    (
      db
        .prepare("SELECT symbol FROM product_unit WHERE id = ?")
        .get(unitId) as {
        symbol: string;
      }
    ).symbol;

  const rowOf = (
    card: ProductDetail,
    held: ReadonlyMap<string, number> | undefined
  ): ProductRecordRow => ({
    id: card.id,
    version: card.version,
    created_at: card.createdAt,
    updated_at: card.updatedAt,
    deleted_at: null,
    code: card.code,
    name: card.name,
    kind: card.kind,
    group: card.groupId,
    unit: symbolOf(card.baseUnitId),
    sale_price: firstVariant(card).salePrice,
    purchase_price: firstVariant(card).purchasePrice,
    price_includes_vat: card.priceIncludesVat,
    vat_rate: card.vatRate,
    vat: card.vat,
    brand: card.brand === "" ? null : card.brand,
    tracking: card.tracking,
    barcode: ownBarcode(card)?.code ?? null,
    variant_count: card.variants.length,
    active: card.status === "active",
    description: card.description === "" ? null : card.description,
    work_type: card.workType,
    work_hours: card.workHours,
    components: card.components.map(({ productId, quantity }) => ({
      product: productId,
      quantity,
    })),
    component_cards: partsOf(card.components),
    ...(held === undefined
      ? {}
      : { on_hand: card.trackStock ? (held.get(card.id) ?? 0) : null }),
    ...extra.read?.(card),
  });

  const cardOf = (id: string): ProductDetail | null => {
    const card = service.products.get(id);
    return card !== null && kinds.includes(card.kind) ? card : null;
  };

  const get = (id: string): ProductRecordRow | null => {
    const card = cardOf(id);
    return card === null ? null : rowOf(card, onHand?.([card.id]));
  };

  const list = ({
    search,
    filters,
    sort,
    offset,
    limit,
  }: ProductRecordQuery): ReturnType<ProductRecord["list"]> => {
    const wanted = listOf(filters.kind);
    const groups = listOf(filters.group) as readonly GroupId[];
    const ids = extra.filter?.(filters) ?? null;
    const page = service.products.list({
      query: search,
      kind:
        wanted.length === 0
          ? kinds
          : kinds.filter((kind) => wanted.includes(kind)),
      ...(groups.length === 0 ? {} : { groupId: groups }),
      ...(typeof filters.active === "boolean"
        ? { status: filters.active ? "active" : "passive" }
        : {}),
      ...(ids === null ? {} : { ids }),
      sort: SORTS.get(sort.field) ?? "name",
      direction: sort.direction,
      offset,
      limit,
    });
    const held = onHand?.(page.rows.map((row) => row.id));
    return {
      rows: page.rows.map((row) =>
        rowOf(service.products.get(row.id) as ProductDetail, held)
      ),
      total: page.total,
    };
  };

  const KINDS_SQL = "p.kind IN (SELECT value FROM json_each(?))";
  const kindList = JSON.stringify(kinds);

  /**
   * The cards of a name. Two names of one key have the same words in the same order, so the search
   * index gives the few that may match; the key then decides (`name_sort` keeps "Çay" and "ÇAY"
   * apart). A name without a letter or digit the index keeps is looked for among all of them.
   */
  const namedAs = (value: string): string[] => {
    const key = uniqueKey(value);
    const words = searchText(value);
    const rows = db
      .prepare(
        `SELECT p.id, p.name FROM ${
          words === ""
            ? "product_product p WHERE"
            : `product_product_fts f JOIN product_search_row r ON r.rowid = f.rowid
             JOIN product_product p ON p.id = r.product_id WHERE product_product_fts MATCH ? AND`
        } p.deleted_at IS NULL AND ${KINDS_SQL} ORDER BY p.name_sort, p.id`
      )
      .all(...(words === "" ? [] : [`"${words}"`]), kindList) as {
      id: string;
      name: string;
    }[];
    return rows.filter(({ name }) => uniqueKey(name) === key).map(idOf);
  };

  const codedAs = (value: string): string[] =>
    (
      db
        .prepare(
          `SELECT p.id FROM product_product p WHERE p.code_key = ? AND p.deleted_at IS NULL AND ${KINDS_SQL}`
        )
        .all(uniqueKey(value), kindList) as { id: string }[]
    ).map(idOf);

  /** The card whose shown barcode it is: a carton's or another variant's is not on the record. */
  const barcodedAs = (value: string): string[] => {
    const key = uniqueKey(value);
    const rows = db
      .prepare(
        `SELECT v.product_id AS id FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
         WHERE b.code_key = ? AND b.deleted_at IS NULL AND v.deleted_at IS NULL`
      )
      .all(key) as { id: string }[];
    return rows.map(idOf).filter((id) => {
      const card = cardOf(id);
      const shown = card === null ? undefined : ownBarcode(card);
      return shown !== undefined && uniqueKey(shown.code) === key;
    });
  };

  const FINDS: ReadonlyMap<string, (value: string) => string[]> = new Map([
    ["name", namedAs],
    ["code", codedAs],
    ["barcode", barcodedAs],
  ]);

  /** The unit of a symbol: the card's own, else a live one of the file. */
  const unitOf = (value: unknown, card: ProductDetail | null): UnitId => {
    const symbol = textOf(value).trim() || "adet";
    if (card !== null && symbolOf(card.baseUnitId) === symbol)
      return card.baseUnitId;
    const unit = db
      .prepare(
        "SELECT id FROM product_unit WHERE symbol_key = ? AND deleted_at IS NULL"
      )
      .get(uniqueKey(symbol)) as { id: string } | undefined;
    return (
      unit?.id ??
      refuse("INVALID", texts.baseUnitMissing, "unitNotFound", "unit")
    );
  };

  const nextCode = (change: ProductRecordChange): string => {
    if (codePrefix === undefined) return service.products.nextCode();
    const prefix =
      typeof codePrefix === "string" ? codePrefix : codePrefix(change);
    return service.products.nextCode({ prefix });
  };

  /** The card a save writes; what the record does not show goes back as it is. */
  const draftOf = (
    change: ProductRecordChange,
    version: number | null
  ): ProductInput => {
    const { value, values, card } = change;
    const code =
      card?.code ?? (textOf(value("code")).trim() || nextCode(change));
    const prices = {
      salePrice: (value("sale_price") ?? null) as never,
      purchasePrice: (value("purchase_price") ?? null) as never,
    };
    const pricesGiven =
      Object.hasOwn(values, "sale_price") ||
      Object.hasOwn(values, "purchase_price");
    const parts = (value("components") ?? []) as readonly {
      readonly product: string;
      readonly quantity: number;
    }[];
    // The same parts are left out: a part removed since is kept, not refused, until it is changed.
    const samePart = (part: (typeof parts)[number], index: number): boolean => {
      const kept = card?.components[index];
      return (
        kept?.productId === part.product && kept.quantity === part.quantity
      );
    };
    const isSameParts =
      parts.length === (card?.components.length ?? 0) && parts.every(samePart);
    const fields = {
      code,
      name: textOf(value("name")),
      kind: (value("kind") ?? firstKind) as ProductKind,
      groupId: (value("group") ?? null) as GroupId | null,
      baseUnitId: unitOf(value("unit"), card),
      vatRate: (value("vat_rate") ?? null) as never,
      brand: textOf(value("brand")),
      tracking: (value("tracking") ?? "none") as never,
      status: value("active") === false ? "passive" : "active",
      description: textOf(value("description")),
      workType: (value("work_type") ?? null) as string | null,
      workHours: (value("work_hours") ?? null) as number | null,
      barcodes: barcodesOf(card, value("barcode")),
      ...(withVat !== undefined && (card === null || pricesGiven)
        ? { priceIncludesVat: withVat }
        : {}),
    } as const;
    if (!kinds.includes(fields.kind))
      throw new TypeError(
        `productRecord: a card of this record is one of ${kinds.join(", ")}, received ${String(fields.kind)}`
      );
    const components = isSameParts
      ? undefined
      : parts.map(({ product, quantity }) => ({
          productId: product,
          quantity,
        }));
    if (card === null)
      return {
        id: null,
        ...fields,
        ...(components === undefined ? {} : { components }),
        variants: [{ id: null, key: "default", sku: code, ...prices }],
      };
    const { components: kept, ...rest } = card;
    void kept;
    return {
      ...rest,
      ...fields,
      version: version as number,
      ...(components === undefined ? {} : { components }),
      variants: card.variants.map((variant, index) =>
        index === 0 ? { ...variant, ...prices } : variant
      ),
    };
  };

  const save = (
    { values, version }: ProductRecordSave,
    previous: ProductRecordRow | null
  ): string =>
    context.transaction(() => {
      const card = previous === null ? null : cardOf(previous.id);
      if (previous !== null && card === null)
        refuse("NOT_FOUND", texts.notFound, "productNotFound");
      const change: ProductRecordChange = {
        value: (field) =>
          Object.hasOwn(values, field)
            ? values[field]
            : (previous?.[field] ?? null),
        values,
        card,
      };
      try {
        const draft = draftOf(change, version);
        const id = service.products.save(extra.input?.(draft, change) ?? draft);
        extra.save?.(id, change);
        return id;
      } catch (error) {
        throw asRecordRefusal(error);
      }
    });

  const removeCard = (
    { id, version }: { readonly id: string; readonly version: number },
    before?: (productId: ProductId) => void
  ): void => {
    context.transaction(() => {
      if (cardOf(id)?.version !== version)
        refuse("CONFLICT", texts.changed, "versionConflict");
      before?.(id);
      const [skipped] = service.products.remove([id]).skipped;
      if (skipped !== undefined)
        refuse(skipped.code, skipped.reason, "productInUse");
    });
  };

  const restore = ({
    id,
    version,
  }: {
    readonly id: string;
    readonly version: number;
  }): ProductRecordRow =>
    context.transaction(() => {
      const kept = context.db
        .prepare("SELECT version, deleted_at FROM product_product WHERE id = ?")
        .get(id) as { version: number; deleted_at: string | null } | undefined;
      if (kept !== undefined && kept.version !== version)
        refuse("CONFLICT", texts.changed, "versionConflict");
      const [skipped] = service.products.restore([id as ProductId]).skipped;
      if (skipped !== undefined)
        refuse(skipped.code, skipped.reason, "productNotRestored");
      extra.restore?.(id as ProductId);
      return get(id) as ProductRecordRow;
    });

  return Object.freeze({
    list,
    get,
    find: (field, value) => FINDS.get(field)?.(value),
    save,
    restore,
    remove: (item) => {
      removeCard(item);
    },
    undoInsert: (item) => {
      removeCard(item, extra.undoInsert);
    },
  } satisfies ProductRecord);
};

export type {
  ProductRecord,
  ProductRecordChange,
  ProductRecordExtra,
  ProductRecordOptions,
  ProductRecordQuery,
  ProductRecordRow,
  ProductRecordSave,
};
export { productRecord };
