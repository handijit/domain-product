import type { Pct2, Price4, Qty4 } from "@handijitcom/decimal";

import type {
  AxisId,
  AxisValueId,
  AccountId,
  BarcodeRuleId,
  GroupId,
  PriceListId,
  PriceListLineId,
  ProductCodeId,
  ProductId,
  ProductUnitId,
  UnitId,
  VariantId,
} from "./ids";
import type {
  AxisValues,
  BarcodeKind,
  BarcodeRuleLayout,
  ExpiryKind,
  IssueRule,
  ListCursor,
  PartQualityClass,
  ProductCodeKind,
  ProductKind,
  ProductOtv,
  SerialFormat,
  Status,
  SupplierItemKind,
  TrackingKind,
  UnitKind,
} from "./model";

type UnitInput = {
  id: UnitId | null;
  version?: number;
  name: string;
  symbol: string;
  kind: UnitKind;
  decimals: number;
};
type GroupInput = {
  id: GroupId | null;
  version?: number;
  parentId: GroupId | null;
  name: string;
  code?: string | null;
  /** The rate its cards take when they have none; null for none. Left out, the group keeps its own. */
  vatRate?: Pct2 | null;
  /** Another rate for buying; null when buying takes `vatRate`. Left out, kept. */
  purchaseVatRate?: Pct2 | null;
  /** GİB's exemption reason code (three digits) of a 0 % rate; null for none. Left out, kept. */
  exemptionCode?: string | null;
};
type AxisInput = {
  id: AxisId | null;
  version?: number;
  name: string;
  /** Every value the axis keeps, in order: a value left out is removed (when no variant uses it). */
  values: readonly {
    id: AxisValueId | null;
    value: string;
    shortCode?: string;
  }[];
};
/** One value of an axis, saved on its own (`axes.saveValue`). */
type AxisValueInput = {
  /** null for a new value, added at the end of the axis. */
  id: AxisValueId | null;
  /** The value's lock: given (as the screen read it), a value changed since is refused. */
  version?: number;
  value: string;
  shortCode?: string;
};
/** One product code, saved on its own (`codes.save`); the card keeps its other codes. */
type ProductCodeSaveInput = Omit<ProductCodeInput, "replaces"> & {
  /** null for a new code. */
  id: ProductCodeId | null;
  /** The code's lock: given, a code changed since is refused. */
  version?: number;
  productId: ProductId;
};
type ProductUnitInput = {
  unitId: UnitId;
  /** Base units in one of this unit (`Qty4`): 1 koli of 12 adet is 120 000. */
  factor: Qty4;
  isPurchaseDefault?: boolean;
  isSaleDefault?: boolean;
};
type VariantInput = {
  /** null for a new variant. */
  id: VariantId | null;
  /** The variant's own lock: given (as the card read it), a variant changed since is refused. */
  version?: number;
  /** How barcodes of the same input name it: the id as text, or any text for a new one. */
  key: string;
  sku: string;
  axisValues?: AxisValues;
  purchasePrice?: Price4 | null;
  salePrice?: Price4 | null;
  /**
   * The number a scale knows it by (PLU): a whole number from 1, no other live variant's. null for
   * none. Left out, the variant keeps its own.
   */
  scalePlu?: number | null;
  status?: Status;
};
type BarcodeInput = {
  code: string;
  variantKey: string;
  /** The unit the code stands for: null (or the base unit) for one base unit. */
  unitId?: UnitId | null;
  kind?: BarcodeKind;
  supplierId?: AccountId | null;
  /**
   * The card's barcode this one takes the place of: that row stays (its id and its place among the
   * card's barcodes) and its code changes. Without it, a new code is a new, last barcode. A code
   * the card does not have, or a new code it already has, is as left out.
   */
  replaces?: string;
};
type ProductCodeInput = {
  kind: ProductCodeKind;
  code: string;
  note?: string;
  accountId?: AccountId | null;
  /** The card's code of the same kind this one takes the place of, as a barcode's `replaces`. */
  replaces?: string;
};
/**
 * A whole product card. Units, variants, barcodes, codes and axes are the card's full lists: a
 * row left out is removed, a new one added, a kept one changed in place (its id stays, so
 * documents and barcodes keep pointing at it).
 */
type ProductInput = {
  id: ProductId | null;
  version?: number;
  code: string;
  name: string;
  groupId?: GroupId | null;
  brand?: string;
  kind?: ProductKind;
  baseUnitId: UnitId;
  tracking?: TrackingKind;
  expiryKind?: ExpiryKind;
  shelfLifeDays?: number | null;
  issueRule?: IssueRule;
  /** Only for a serial product; left out, a product keeps its own. */
  serialFormat?: SerialFormat;
  /**
   * The card's own rate (`Pct2`: %20 is 2000), only when it differs from its group's and the
   * company's; null for none. Default none; left out, the card keeps its own.
   */
  vatRate?: Pct2 | null;
  /** Whether the prices include VAT (and ÖTV). Default false. */
  priceIncludesVat?: boolean;
  /** The ISO 4217 code of the card's prices; lower case is taken in upper case. Default `TRY`. */
  currency?: string;
  /**
   * Whether stock is kept for it. Default true for goods; a service or labour never keeps stock
   * (true is refused for one, and a card that becomes one drops it). A service or labour that
   * becomes goods keeps stock: the `false` its card read gives is taken as left out.
   */
  trackStock?: boolean;
  /** The ÖTV; null for none. Default none. */
  otv?: ProductOtv | null;
  /** GİB's withholding code (three digits); null or blank for none. Default none. */
  withholdingCode?: string | null;
  /** GİB's exemption reason code (three digits); null or blank for none. Default none. */
  exemptionCode?: string | null;
  /** Stopaj (`Pct2`, 0 to %100); null for none. Default none. */
  withholdingTaxRate?: Pct2 | null;
  weightGrams?: number | null;
  /** The support period in whole days from 0; null for none. Left out, the card keeps its own. */
  supportDays?: number | null;
  /** The kind of work (up to 64 characters); null or blank for none. Left out, the card keeps its own. */
  workType?: string | null;
  /** How long the work takes, whole hours from 1 to 999; null for none. Left out, the card keeps its own. */
  workHours?: number | null;
  /**
   * The parts the card brings along: live goods cards (not a service or labour, not itself), each
   * once, with a quantity above 0. Left out, the card keeps its own; empty clears them.
   */
  components?: readonly { productId: ProductId; quantity: number }[];
  /**
   * The names the card is marked with, each one of `createProductService`'s `flags`. Left out, the
   * card keeps its own; empty clears them.
   */
  flags?: readonly string[];
  /**
   * The part's quality class (`PART_QUALITY_CLASSES` or one `createProductService`'s
   * `qualityClasses` adds); null for none. Left out, the card keeps its own.
   */
  qualityClass?: PartQualityClass | null;
  description?: string;
  status?: Status;
  axisIds?: readonly AxisId[];
  units?: readonly ProductUnitInput[];
  variants: readonly VariantInput[];
  barcodes?: readonly BarcodeInput[];
  codes?: readonly ProductCodeInput[];
  /**
   * The custom field values as `@handijitcom/domain-custom-field`'s `customValuesPatch` gives them
   * (`{ custom_json, custom_search }`), validated by the caller against the field definitions; left
   * out, a product keeps its own.
   */
  custom?: {
    readonly custom_json: string;
    readonly custom_search: string;
  };
};
/** `price` is a card's lowest sale price; a card without one comes before every price. */
type ProductSort = "name" | "code" | "updated" | "price";
/** A series of product codes: its prefix (`P-`) and the least number of digits (default 6). */
type ProductCodeSeries = {
  prefix: string;
  width?: number;
};
type ProductListInput = {
  /** Words of a code, name, brand, stock code, variant label, barcode or product code. */
  query?: string;
  /** Only these products. */
  ids?: readonly ProductId[] | null;
  status?: Status | "all";
  /** The group and every group under it; of a list, any of them (an empty list finds nothing). */
  groupId?: GroupId | readonly GroupId[] | null;
  /** A kind, or any of a list (an empty list finds nothing). */
  kind?: ProductKind | readonly ProductKind[] | null;
  /** Cards marked with a flag, or with any of a list (an empty list finds nothing). */
  flag?: string | readonly string[] | null;
  sort?: ProductSort;
  direction?: "asc" | "desc";
  /** The next page after this cursor (keyset); without it, the first page (or `offset`). */
  after?: ListCursor | null;
  /** Rows to skip from the start, for a screen that pages by number; prefer `after`. */
  offset?: number;
  limit?: number;
};
/** A scale label's rule (`barcodes.rules.save`). */
type BarcodeRuleInput = BarcodeRuleLayout & {
  id: BarcodeRuleId | null;
  version?: number;
  name: string;
};
type LinkBarcodeInput = {
  code: string;
  variantId: VariantId;
  /** The unit the code stands for: null (or the base unit), or one of the product's units. */
  unitId: UnitId | null;
  kind?: BarcodeKind;
};
type SupplierItemInput = {
  /** null: for every supplier. */
  supplierId: AccountId | null;
  kind: SupplierItemKind;
  code: string;
  variantId: VariantId;
  productUnitId?: ProductUnitId | null;
};
/** A price list (`priceLists.save`). */
type PriceListInput = {
  id: PriceListId | null;
  version?: number;
  name: string;
  /** ISO 4217 (`TRY`, `USD`); lower case is taken in upper case. Fixed once the list has lines. */
  currency: string;
  /** Default false (a new list), the list's own (a saved one). */
  pricesIncludeVat?: boolean;
  /** `YYYY-MM-DD`; null or left out: from the start. */
  validFrom?: string | null;
  /** `YYYY-MM-DD`, inclusive; null or left out: with no end. */
  validTo?: string | null;
};
/** The price lists to list (`priceLists.list`). */
type PriceListListInput = {
  /** Words of the name (Turkish folding). */
  query?: string;
  /** Only the lists that hold on this day (`YYYY-MM-DD`). */
  activeOn?: string | null;
};
/** A product's price on a list (`priceLists.saveLine`). */
type PriceListLineInput = {
  id: PriceListLineId | null;
  version?: number;
  /** The list; a saved line stays on its own list. */
  priceListId: PriceListId;
  productId: ProductId;
  /** Per base unit, in the list's currency (`Price4`), never below zero. */
  price: Price4;
  /** In base units (`Qty4`); 0 (the default) for any quantity. */
  minQuantity?: Qty4;
  /** `Pct2`, 0 (the default) to %100. */
  discountRate?: Pct2;
  /** `YYYY-MM-DD`; null or left out: the list's. */
  validFrom?: string | null;
  validTo?: string | null;
};
/**
 * What a line's price is resolved from (`priceLists.resolve`; the bookkeeping engine's
 * `catalog.resolvePrice`). The account's list and discount come from `@handijitcom/domain-party`'s
 * account (`price_list_id`, `discount_rate`), which the caller reads: this package does not
 * depend on it.
 */
type PriceResolveInput = {
  productId: ProductId;
  /**
   * The line's variant, whose sale price the card gives. Left out, a product with one live
   * variant gives that one's; one with several gives none from the card.
   */
  variantId?: VariantId | null;
  /** A list chosen for the document (a reprice), tried before the account's. */
  priceListId?: PriceListId | null;
  /** The account's price list. */
  accountPriceListId?: PriceListId | null;
  /** The account's discount (`Pct2`), applied after the list line's. */
  accountDiscountRate?: Pct2 | null;
  /** The document's day (`YYYY-MM-DD`). */
  date: string;
  /** The line's quantity in base units (`Qty4`), never below zero. */
  quantity: Qty4;
};

export type {
  BarcodeRuleInput,
  AxisInput,
  AxisValueInput,
  BarcodeInput,
  GroupInput,
  LinkBarcodeInput,
  PriceListInput,
  PriceListLineInput,
  PriceListListInput,
  PriceResolveInput,
  ProductCodeInput,
  ProductCodeSaveInput,
  ProductCodeSeries,
  ProductInput,
  ProductListInput,
  ProductSort,
  ProductUnitInput,
  SupplierItemInput,
  UnitInput,
  VariantInput,
};
