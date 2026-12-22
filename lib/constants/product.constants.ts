// The module's lists and the rows it ships. A closed list is the CHECK of its column in
// `PRODUCT_SCHEMA_SQL` (or of a later step); the three a sector package extends (product code
// kinds, serial formats and part quality classes, motor §4.13) have no CHECK and are checked by the service against the list plus
// `createProductService`'s `codeKinds`, `serialFormats` and `qualityClasses`. The screens read the same lists.

/** What a unit measures. */
const UNIT_KINDS = [
  "count",
  "weight",
  "length",
  "area",
  "volume",
  "package",
  "time",
] as const;

/**
 * How a product is kept: stock, consumable, fixed asset, a service, or labour (a technician's
 * work, billed by time). A service and labour never keep stock (`STOCKLESS_KINDS`).
 */
const PRODUCT_KINDS = [
  "stock",
  "consumable",
  "asset",
  "service",
  "labor",
] as const;

/** The kinds that never keep stock: their cards read `trackStock: false` and never move. */
const STOCKLESS_KINDS = ["service", "labor"] as const;

/** How a product's pieces are told apart: not at all, by lot, by serial number. */
const TRACKING_KINDS = ["none", "lot", "serial"] as const;

/** Which date a lot carries: none, use by (SKT), best before (TETT), a shelf life in days. */
const EXPIRY_KINDS = ["none", "use_by", "best_before", "shelf_life"] as const;

/** Which lot an issue takes first: first expired, first in, or the user's choice. */
const ISSUE_RULES = ["fefo", "fifo", "free"] as const;

/**
 * The serial number formats every file knows: free text, or a 15-digit IMEI with its Luhn check
 * digit. A sector package adds its own by name (`createProductService`'s `serialFormats`; its check
 * is `@handijitcom/domain-stock`'s `serialFormats`).
 */
const SERIAL_FORMATS = ["free", "imei"] as const;

/**
 * The part quality classes every file knows: the maker's original part, or an equivalent. A
 * sector package adds its own by name (`createProductService`'s `qualityClasses`: a service
 * pack, a used part); the column has no CHECK.
 */
const PART_QUALITY_CLASSES = ["original", "equivalent"] as const;

/** A record's state: passive records stay in history and reports but leave pickers. */
const STATUSES = ["active", "passive"] as const;

/** Where a barcode comes from. `internal` codes are made by `barcodes.generateInternal`. */
const BARCODE_KINDS = [
  "manufacturer",
  "supplier",
  "internal",
  "scale",
] as const;

/** What a scale label's value is: a weight in kilograms or a price in liras. */
const BARCODE_RULE_MEASURES = ["weight", "price"] as const;

/** The highest PLU a scale label's ten digits hold. */
const MAX_SCALE_PLU = 9_999_999_999;

/** The kinds of the other codes a product is known by; a sector package adds its own (`codeKinds`). */
const PRODUCT_CODE_KINDS = [
  "oem",
  "equivalent",
  "manufacturer",
  "supplier",
  "old",
] as const;

/** How a supplier names an item on its despatch advice: by its own code, or by a name. */
const SUPPLIER_ITEM_KINDS = ["seller-code", "name"] as const;

/** The polymorphic type of a supplier or account reference: `@handijitcom/domain-party`'s account (data contract §3.2). */
const ACCOUNT_TYPE = "party.account";

/** The factor of one base unit (`Qty4`): 1 adet is 10 000. */
const BASE_FACTOR = 10_000;

/** The most decimals a unit shows; quantities are kept in ten-thousandths (`Qty4`). */
const MAX_UNIT_DECIMALS = 4;

/** At most this many axes per product, and variants a product's axes may make. */
const MAX_AXES = 3;
const MAX_VARIANTS = 2000;

/** The number series of product codes (`U000001`) and of internal EAN-13 barcodes. */
const PRODUCT_CODE_SERIES = { key: "product.product", prefix: "U", width: 6 };
const INTERNAL_BARCODE_SERIES = {
  key: "product.internal_barcode",
  prefix: "2900000",
};

/** A unit the program ships; its symbol and kind never change, its name and decimals may. */
type SystemUnit = {
  readonly symbol: string;
  readonly name: string;
  readonly kind: (typeof UNIT_KINDS)[number];
  readonly decimals: number;
};

/**
 * The units every file starts with, in the order Stok Takip Programı 1.x shipped them (its ids
 * 1–17): imports, labels and the phone find Adet and the others by their symbol.
 */
const SYSTEM_UNITS: readonly SystemUnit[] = [
  { symbol: "adet", name: "Adet", kind: "count", decimals: 0 },
  { symbol: "kg", name: "Kilogram", kind: "weight", decimals: 3 },
  { symbol: "g", name: "Gram", kind: "weight", decimals: 0 },
  { symbol: "m", name: "Metre", kind: "length", decimals: 2 },
  { symbol: "cm", name: "Santimetre", kind: "length", decimals: 0 },
  { symbol: "m²", name: "Metrekare", kind: "area", decimals: 2 },
  { symbol: "lt", name: "Litre", kind: "volume", decimals: 3 },
  { symbol: "ml", name: "Mililitre", kind: "volume", decimals: 0 },
  { symbol: "koli", name: "Koli", kind: "package", decimals: 0 },
  { symbol: "paket", name: "Paket", kind: "package", decimals: 0 },
  { symbol: "kutu", name: "Kutu", kind: "package", decimals: 0 },
  { symbol: "çift", name: "Çift", kind: "count", decimals: 0 },
  { symbol: "takım", name: "Takım", kind: "count", decimals: 0 },
  { symbol: "top", name: "Top", kind: "package", decimals: 0 },
  { symbol: "rulo", name: "Rulo", kind: "package", decimals: 0 },
  { symbol: "palet", name: "Palet", kind: "package", decimals: 0 },
  { symbol: "düzine", name: "Düzine", kind: "package", decimals: 0 },
];

/** An axis the program ships, with its values (value, short code). */
type SeedAxis = {
  readonly name: string;
  readonly values: readonly (readonly [value: string, shortCode: string])[];
};

/**
 * The axes every file starts with (Stok Takip Programı 1.x's ids 1–4) and their values (ids
 * 1–14, Beden's first, then Renk's).
 */
const SEED_AXES: readonly SeedAxis[] = [
  {
    name: "Beden",
    values: [
      ["XS", "XS"],
      ["S", "S"],
      ["M", "M"],
      ["L", "L"],
      ["XL", "XL"],
      ["XXL", "2XL"],
    ],
  },
  {
    name: "Renk",
    values: [
      ["Siyah", "SYH"],
      ["Beyaz", "BYZ"],
      ["Lacivert", "LCV"],
      ["Gri", "GRI"],
      ["Kırmızı", "KRM"],
      ["Mavi", "MAV"],
      ["Yeşil", "YSL"],
      ["Bej", "BEJ"],
    ],
  },
  { name: "Numara", values: [] },
  { name: "Ölçü", values: [] },
];

export {
  BARCODE_KINDS,
  BARCODE_RULE_MEASURES,
  BASE_FACTOR,
  ACCOUNT_TYPE,
  EXPIRY_KINDS,
  INTERNAL_BARCODE_SERIES,
  ISSUE_RULES,
  MAX_AXES,
  MAX_SCALE_PLU,
  MAX_UNIT_DECIMALS,
  MAX_VARIANTS,
  PART_QUALITY_CLASSES,
  PRODUCT_CODE_KINDS,
  PRODUCT_CODE_SERIES,
  PRODUCT_KINDS,
  SEED_AXES,
  SERIAL_FORMATS,
  STATUSES,
  STOCKLESS_KINDS,
  SUPPLIER_ITEM_KINDS,
  SYSTEM_UNITS,
  TRACKING_KINDS,
  UNIT_KINDS,
};
export type { SeedAxis, SystemUnit };
