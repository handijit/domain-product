import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";

import type {
  BARCODE_KINDS,
  BARCODE_RULE_MEASURES,
  EXPIRY_KINDS,
  ISSUE_RULES,
  PART_QUALITY_CLASSES,
  PRODUCT_CODE_KINDS,
  PRODUCT_KINDS,
  SERIAL_FORMATS,
  STATUSES,
  SUPPLIER_ITEM_KINDS,
  TRACKING_KINDS,
  UNIT_KINDS,
} from "../constants/product.constants";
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

type UnitKind = (typeof UNIT_KINDS)[number];
type ProductKind = (typeof PRODUCT_KINDS)[number];
type TrackingKind = (typeof TRACKING_KINDS)[number];
type ExpiryKind = (typeof EXPIRY_KINDS)[number];
type IssueRule = (typeof ISSUE_RULES)[number];
/**
 * A serial number format: one of `SERIAL_FORMATS`, or one a sector package adds through
 * `createProductService`'s `serialFormats` (motor §4.13).
 */
type SerialFormat =
  (typeof SERIAL_FORMATS)[number] | (string & Record<never, never>);
/**
 * A part's quality class: one of `PART_QUALITY_CLASSES`, or one a sector package adds through
 * `createProductService`'s `qualityClasses` (motor §4.13).
 */
type PartQualityClass =
  (typeof PART_QUALITY_CLASSES)[number] | (string & Record<never, never>);
type Status = (typeof STATUSES)[number];
type BarcodeKind = (typeof BARCODE_KINDS)[number];
type BarcodeRuleMeasure = (typeof BARCODE_RULE_MEASURES)[number];
/** A product code's kind: one of `PRODUCT_CODE_KINDS`, or one a sector package adds (`codeKinds`). */
type ProductCodeKind =
  (typeof PRODUCT_CODE_KINDS)[number] | (string & Record<never, never>);
type SupplierItemKind = (typeof SUPPLIER_ITEM_KINDS)[number];
/** A unit with the number of product cards using it (as base unit or as one of their units). */
type Unit = {
  id: UnitId;
  version: number;
  name: string;
  symbol: string;
  kind: UnitKind;
  /** How many decimals a quantity in this unit shows (adet 0, kg 3). */
  decimals: number;
  /** A unit the program ships: its symbol and kind are fixed, and it cannot be removed. */
  isSystem: boolean;
  usage: number;
};
/** What a rate is asked for: a group may give another one for buying. */
type VatPurpose = "sale" | "purchase";
/** The rate a new line of a card takes, and where it comes from. */
type ProductVat = {
  rate: Pct2;
  /** `none`: the program has no VAT, and the rate is 0. */
  source: "card" | "group" | "company" | "none";
  /** The group that gave it, by name (it may be one above the card's); null otherwise. */
  groupName: string | null;
  /** GİB's exemption reason code, only with a 0 % rate. */
  exemptionCode: string | null;
};
/** A group of the tree, with its path ("Kırtasiye › Kalem") and its own product count. */
type Group = {
  id: GroupId;
  version: number;
  parentId: GroupId | null;
  name: string;
  code: string | null;
  /** The rate of its cards that have none of their own (`Pct2`); null when the group gives none. */
  vatRate: Pct2 | null;
  /** Another rate for buying them; null when buying takes `vatRate`. */
  purchaseVatRate: Pct2 | null;
  /** GİB's exemption reason code of its 0 % rate (three digits). */
  exemptionCode: string | null;
  path: string;
  productCount: number;
};
type AxisValue = {
  id: AxisValueId;
  version: number;
  value: string;
  shortCode: string;
};
type Axis = {
  id: AxisId;
  version: number;
  name: string;
  values: AxisValue[];
};
/** The axis values of a variant: axis id → value id. */
type AxisValues = Readonly<Record<string, AxisValueId>>;
/** A unit of a product beside its base unit: 1 koli = `factor` base units. */
type ProductUnit = {
  id: ProductUnitId;
  unitId: UnitId;
  /** How many base units one of this unit is, in ten-thousandths (1 koli of 12 → 120 000). */
  factor: Qty4;
  isPurchaseDefault: boolean;
  isSaleDefault: boolean;
};
type Variant = {
  id: VariantId;
  version: number;
  /** The key barcodes of the card name it by: the variant's id as text. */
  key: string;
  sku: string;
  axisValues: AxisValues;
  /** "M / Siyah": its values in the product's axis order; empty for a product without axes. */
  label: string;
  purchasePrice: Price4 | null;
  salePrice: Price4 | null;
  /** The number a scale knows it by (PLU), unique among live variants; null for none. */
  scalePlu: number | null;
  status: Status;
};
type Barcode = {
  code: string;
  /** The variant's key (its id as text). */
  variantKey: string;
  /** The unit the code stands for: null for the base unit, a product unit's unit otherwise. */
  unitId: UnitId | null;
  kind: BarcodeKind;
  supplierId: AccountId | null;
};
type ProductCode = {
  kind: ProductCodeKind;
  code: string;
  note: string;
  accountId: AccountId | null;
};
/** A stored product code with its id and lock (`codes.list`). */
/**
 * A part a service or labour card brings along (program-docs ux/oto-servis.md §1.11): a goods
 * card and its quantity in the card's base unit. The part's price is its own, never kept here.
 */
type ProductComponent = {
  productId: ProductId;
  /** `Qty4`: 1 adet is 10 000; more than 0. */
  quantity: Qty4;
};

type ProductCodeRecord = ProductCode & {
  id: ProductCodeId;
  version: number;
  productId: ProductId;
};
/**
 * The special consumption tax (ÖTV) a product carries, in `@handijitcom/domain-tax`'s `OtvInput`
 * shape, so a document line takes it as it is: a share of the line's base (`rate`, `Pct2`; it
 * may be above 100 %), or a fixed amount per base unit (`perUnit`, `Price4`, in the card's
 * currency). `code` is GİB's tax type code of the good's ÖTV list (`0071`, `9077`, `0073`…;
 * four digits), checked against the list by `@handijitcom/domain-tax` on the document's day.
 */
type ProductOtv =
  | {
      kind: "percent";
      rate: Pct2;
      code: string | null;
    }
  | {
      kind: "fixed";
      perUnit: Price4;
      code: string | null;
    };
/** A product card as the card screen edits it. */
type ProductDetail = {
  id: ProductId;
  version: number;
  code: string;
  name: string;
  groupId: GroupId | null;
  brand: string;
  kind: ProductKind;
  baseUnitId: UnitId;
  tracking: TrackingKind;
  expiryKind: ExpiryKind;
  shelfLifeDays: number | null;
  issueRule: IssueRule;
  serialFormat: SerialFormat;
  /** The card's own rate; null when it takes its group's, else the company's. 0 is a rate. */
  vatRate: Pct2 | null;
  /** The rates a new line takes today, and where each comes from. */
  vat: { sale: ProductVat; purchase: ProductVat };
  /**
   * Whether the card's sale and purchase prices include VAT (and ÖTV), as a document whose
   * prices include VAT takes them.
   */
  priceIncludesVat: boolean;
  /** The ISO 4217 code of the card's prices (`TRY`). */
  currency: string;
  /** Whether stock is kept for it; always false for a service and for labour. */
  trackStock: boolean;
  otv: ProductOtv | null;
  /** GİB's VAT withholding (tevkifat) code the card's sales take (`601`…; three digits). */
  withholdingCode: string | null;
  /** GİB's VAT exemption reason code for a 0 % rate (`301`, `350`…; three digits). */
  exemptionCode: string | null;
  /** The income tax withholding (stopaj, `Pct2`) on the card's lines; domain-tax's `stopajRate`. */
  withholdingTaxRate: Pct2 | null;
  weightGrams: number | null;
  /**
   * The support period in days (destek süresi): how long a repair with this part or service is
   * supported; the delivery receipt prints it. Null for none.
   */
  supportDays: number | null;
  /** The part's quality class (`PART_QUALITY_CLASSES` or a sector's); null for none. */
  qualityClass: PartQualityClass | null;
  /**
   * The kind of work a service or labour card is (the program's own code, an oto servis work type
   * `BAKIM`); null for none.
   */
  workType: string | null;
  /** How long the work takes, in whole hours; null for none. */
  workHours: number | null;
  /** The parts the card brings along, in order (a service's parts); empty for none. */
  components: ProductComponent[];
  /**
   * The names the program marks the card with (alcohol, tobacco, a cold chain), of
   * `createProductService`'s `flags`, in name order; empty for none.
   */
  flags: string[];
  description: string;
  status: Status;
  axisIds: AxisId[];
  units: ProductUnit[];
  variants: Variant[];
  barcodes: Barcode[];
  codes: ProductCode[];
  /** The custom field values (`@handijitcom/domain-custom-field`'s JSON column), as stored. */
  customJson: string;
  createdAt: string;
  updatedAt: string;
};
/** A row of the product list. Stock quantities and values are the stock ledger's to add. */
type ProductListRow = {
  id: ProductId;
  version: number;
  code: string;
  name: string;
  brand: string;
  groupId: GroupId | null;
  groupName: string | null;
  baseUnitId: UnitId;
  unitSymbol: string;
  unitDecimals: number;
  /** The first barcode in the base unit, else the first one. */
  barcode: string | null;
  variantCount: number;
  kind: ProductKind;
  tracking: TrackingKind;
  expiryKind: ExpiryKind;
  /** The lowest sale price of its variants. */
  salePrice: Price4 | null;
  status: Status;
  updatedAt: string;
};
/** Where the next page of a list starts (keyset): the last row's sort value and id. */
type ListCursor = {
  readonly key: string;
  readonly id: string;
};
type ProductPage = {
  rows: ProductListRow[];
  /** Every row the filter matches. */
  total: number;
  /** The cursor of the next page, or null on the last one. */
  next: ListCursor | null;
};
/** What a scanned or typed code found. */
type LookupResult =
  | {
      found: false;
      code: string;
    }
  | {
      found: true;
      matchedBy: "barcode" | "sku" | "code";
      variantId: VariantId;
      productId: ProductId;
      code: string;
      name: string;
      variantLabel: string;
      sku: string;
      /** The unit of the line: the barcode's, or the default unit of the purpose; null = base. */
      productUnitId: ProductUnitId | null;
      unitSymbol: string;
      /** Base units in one of that unit (`Qty4`; 10 000 for the base unit). */
      factor: Qty4;
      baseUnitSymbol: string;
      baseDecimals: number;
      kind: ProductKind;
      tracking: TrackingKind;
      expiryKind: ExpiryKind;
      purchasePrice: Price4 | null;
      salePrice: Price4 | null;
      /** The rate a line of the asked purpose takes (a sale's when none is asked). */
      vatRate: Pct2;
    };
/** How an EAN-13 of a scale is laid out: `prefix + itemDigits + valueDigits` is 12 digits. */
type BarcodeRuleLayout = {
  /** The leading digits, starting with 2 (`27`). */
  prefix: string;
  /** Digits of the PLU. */
  itemDigits: number;
  /** Digits of the weight or the price. */
  valueDigits: number;
  /** Digits of the value after the decimal point: 3 for grams of a kilogram, 2 for kuruş. */
  decimals: number;
  measure: BarcodeRuleMeasure;
};
/** A stored rule; no two live rules have one prefix, and of nested prefixes the longest reads. */
type BarcodeRule = BarcodeRuleLayout & {
  id: BarcodeRuleId;
  version: number;
  name: string;
};
/** What a scale label said. */
type ScaleLabel = {
  ruleId: BarcodeRuleId;
  measure: BarcodeRuleMeasure;
  plu: number;
  /** The value as printed: `units / 10 ** decimals` kilograms or liras. */
  units: number;
  decimals: number;
  /**
   * The weight in the product's base unit; null on a price label, for an unknown PLU and for a
   * product with neither kilogram nor gram among its units.
   */
  quantity: Qty4 | null;
  /** The line's amount on a price label, null on a weight label. */
  amount: Kurus | null;
};
/**
 * A scan (`barcodes.resolve`): the lookup, with the scale label it was read from. A label whose
 * PLU no variant has is `found: false` with its `label`, so the screen can name the PLU.
 */
type ScanResult = LookupResult & { label: ScaleLabel | null };
/** A variant for a line picker. Its stock is the stock ledger's to add. */
type VariantPick = {
  variantId: VariantId;
  productId: ProductId;
  code: string;
  name: string;
  variantLabel: string;
  sku: string;
  barcode: string | null;
  baseUnitId: UnitId;
  unitSymbol: string;
  decimals: number;
};
/** What a supplier's code or item name was matched to. */
type SupplierItemMatch = {
  variantId: VariantId;
  productUnitId: ProductUnitId | null;
  kind: SupplierItemKind;
  /** Whether the match is this supplier's own, or one remembered for every supplier. */
  isOwn: boolean;
};
/** A price list (`priceLists.get`, `priceLists.list`). */
type PriceList = {
  id: PriceListId;
  version: number;
  name: string;
  /** The ISO 4217 code of its prices (`TRY`, `USD`). */
  currency: string;
  /** Whether its prices include VAT (and ÖTV). */
  pricesIncludeVat: boolean;
  /** The first day it holds (`YYYY-MM-DD`); null: from the start. */
  validFrom: string | null;
  /** The last day it holds, inclusive; null: with no end. */
  validTo: string | null;
  /** Its live lines on live products. */
  lineCount: number;
};
/** A product's price on a list (`priceLists.lines`). */
type PriceListLine = {
  id: PriceListLineId;
  version: number;
  priceListId: PriceListId;
  productId: ProductId;
  productCode: string;
  productName: string;
  /** Per base unit, in the list's currency (`Price4`). */
  price: Price4;
  /** The least quantity, in base units (`Qty4`), from which the line holds; 0 for any. */
  minQuantity: Qty4;
  /** The discount on the price (`Pct2`); 0 for none. */
  discountRate: Pct2;
  /** The line's own first and last days, within the list's; null: the list's. */
  validFrom: string | null;
  validTo: string | null;
};
/** Where a resolved price came from. */
type PriceSource = "price_list" | "card" | "none";
/** A product's price for a line (`priceLists.resolve`). */
type PriceResolution = {
  /** Per base unit, before the discounts; null when neither a list nor the card has one. */
  price: Price4 | null;
  /** The ISO 4217 code of `price`: the list's, or the card's. */
  currency: string;
  /** Whether `price` includes VAT (and ÖTV): the list's, or the card's. */
  priceIncludesVat: boolean;
  /**
   * The discounts in the order they apply, each to what the previous left (domain-tax's
   * `discountRates`): the list line's, then the account's; a zero one is left out.
   */
  discountRates: Pct2[];
  source: PriceSource;
  /** The list and line the price came from; null for the card's. */
  priceListId: PriceListId | null;
  lineId: PriceListLineId | null;
  /** The line's least quantity; null for the card's. */
  minQuantity: Qty4 | null;
};
/** The outcome of a bulk action: how many went through, and why the others did not. */
type BulkResult = {
  done: number;
  skipped: {
    id: ProductId;
    code: "CONFLICT" | "NOT_FOUND";
    reason: string;
  }[];
};

export type {
  ProductVat,
  VatPurpose,
  ScaleLabel,
  ScanResult,
  Axis,
  AxisValue,
  AxisValues,
  Barcode,
  BarcodeKind,
  BarcodeRule,
  BarcodeRuleLayout,
  BarcodeRuleMeasure,
  BulkResult,
  ExpiryKind,
  Group,
  IssueRule,
  ListCursor,
  LookupResult,
  PartQualityClass,
  PriceList,
  PriceListLine,
  PriceResolution,
  PriceSource,
  ProductCode,
  ProductComponent,
  ProductCodeKind,
  ProductCodeRecord,
  ProductDetail,
  ProductKind,
  ProductListRow,
  ProductOtv,
  ProductPage,
  ProductUnit,
  SerialFormat,
  Status,
  SupplierItemKind,
  SupplierItemMatch,
  TrackingKind,
  Unit,
  UnitKind,
  Variant,
  VariantPick,
};
