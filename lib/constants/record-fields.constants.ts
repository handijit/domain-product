import { SYSTEM_UNITS } from "./product.constants";

// The fields of the product record (`/sqlite`'s `productRecord`) as `@handijitcom/engine-kit`'s
// `defineRecord` takes them. An engine picks the ones its card shows and says any of them in its
// own words: `{ ...PRODUCT_FIELDS.name, label: "Parça adı" }`. Plain data: this package does not
// depend on engine-kit.

const UNIT_OPTIONS = SYSTEM_UNITS.map((unit) => ({
  value: unit.symbol,
  label: unit.name,
}));

/** The fields `productRecord` reads and writes, by name. */
const PRODUCT_FIELDS = Object.freeze({
  /** Made on the first save when left empty, never changed after it; an import may bring its own. */
  code: { kind: "code", label: "Stok kodu", search: true },
  name: { kind: "text", label: "Ad", required: true, search: true },
  /** An engine narrows the options to the kinds its record serves (`kinds`). */
  kind: {
    kind: "choice",
    label: "Tür",
    required: true,
    default: "stock",
    options: [
      { value: "stock", label: "Ürün" },
      { value: "consumable", label: "Sarf" },
      { value: "asset", label: "Demirbaş" },
      { value: "service", label: "Hizmet" },
      { value: "labor", label: "İşçilik" },
    ],
  },
  group: {
    kind: "ref",
    label: "Grup",
    record: "product_group",
    display: "name",
    table: "product_group",
  },
  /** By symbol; an engine with units of its own gives its options. */
  unit: {
    kind: "choice",
    label: "Birim",
    required: true,
    default: "adet",
    options: UNIT_OPTIONS,
  },
  sale_price: {
    kind: "number",
    label: "Satış fiyatı",
    scale: "price4",
    min: 0,
  },
  purchase_price: {
    kind: "number",
    label: "Alış fiyatı",
    scale: "price4",
    min: 0,
  },
  vat_rate: {
    kind: "number",
    label: "KDV oranı",
    scale: "pct2",
    required: true,
    default: 2000,
    min: 0,
    max: 10_000,
  },
  brand: { kind: "text", label: "Marka", search: true },
  tracking: {
    kind: "choice",
    label: "Seri/lot takibi",
    required: true,
    default: "none",
    options: [
      { value: "none", label: "Yok" },
      { value: "lot", label: "Lot (parti)" },
      { value: "serial", label: "Seri no" },
    ],
  },
  /** The first variant's first barcode in the base unit. */
  barcode: { kind: "code", label: "Barkod" },
  /** A passive card stays in history and leaves the pickers. */
  active: { kind: "boolean", label: "Etkin", default: true },
  description: { kind: "text", label: "Açıklama", multiline: true },
  /** The program's own code of the kind of work. */
  work_type: { kind: "text", label: "İş türü", maxLength: 64 },
  work_hours: { kind: "integer", label: "Süre (saat)", min: 1, max: 999 },
  /** What the card brings along; `product` is the part's id. */
  components: {
    kind: "rows",
    label: "Parçalar",
    columns: {
      product: { kind: "text", label: "Parça", required: true },
      quantity: {
        kind: "number",
        label: "Miktar",
        scale: "qty4",
        required: true,
        min: 1,
      },
    },
  },
  /** What the engine's `onHand` answers; a card that keeps no stock has none. */
  on_hand: { kind: "number", label: "Stok", scale: "qty4", readOnly: true },
} as const);

/**
 * The fields a list of the product record can be ordered by. Every other text or number column of
 * the definition says `sortable: false`: a list asked for another order comes by name.
 */
const PRODUCT_SORT_FIELDS = Object.freeze([
  "code",
  "name",
  "sale_price",
] as const);

export { PRODUCT_FIELDS, PRODUCT_SORT_FIELDS };
