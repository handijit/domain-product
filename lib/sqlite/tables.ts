import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "product_";

// The module's tables as `@handijitcom/data`'s table registry knows them (data contract §1, §14):
// each one's class, its columns with their types and scales, its folded business keys and the
// fields folded into `search`. The store, the sync, the export archive and the contract gate
// read these declarations; `PRODUCT_SCHEMA_SQL` makes the same tables.

const unit = defineTable({
  name: "product_unit",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "birim_adi" },
    symbol: { type: "text", specName: "kisaltma" },
    symbol_key: { type: "text", businessKey: "symbol" },
    kind: { type: "text", specName: "tur" },
    decimals: { type: "integer", specName: "ondalik" },
    is_system: { type: "boolean", specName: "sistem" },
    sort: { type: "integer" },
  },
  description:
    "A unit of measure (Adet, Kilogram, Koli); the shipped ones keep a fixed id, symbol and kind.",
});

const group = defineTable({
  name: "product_group",
  prefix: PREFIX,
  class: "main",
  columns: {
    parent_id: {
      type: "id",
      nullable: true,
      references: "product_group",
      specName: "ust_grup_id",
    },
    name: { type: "text", specName: "grup_adi" },
    name_sort: { type: "text" },
    code: { type: "text", nullable: true, specName: "grup_kodu" },
    sort: { type: "integer" },
    vat_rate: { type: "integer", nullable: true, scale: "pct2" },
    purchase_vat_rate: { type: "integer", nullable: true, scale: "pct2" },
    exemption_code: { type: "text", nullable: true },
  },
  description: "A node of the product group tree; never a cycle.",
});

const axis = defineTable({
  name: "product_axis",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "eksen_adi" },
    name_key: { type: "text", businessKey: "name" },
    sort: { type: "integer" },
  },
  description:
    "A variant axis (Beden, Renk); its name is unique among live axes.",
});

const axisValue = defineTable({
  name: "product_axis_value",
  prefix: PREFIX,
  class: "main",
  columns: {
    axis_id: { type: "id", references: "product_axis", specName: "eksen_id" },
    value: { type: "text", specName: "deger" },
    value_key: { type: "text" },
    short_code: { type: "text", specName: "kisa_kod" },
    sort: { type: "integer" },
  },
  description:
    "A value of an axis (M, Siyah) with the short code a stock code takes; unique within its axis.",
});

const product = defineTable({
  name: "product_product",
  prefix: PREFIX,
  class: "main",
  columns: {
    code: { type: "text", specName: "urun_kodu" },
    code_key: { type: "text", businessKey: "code" },
    name: { type: "text", specName: "urun_adi" },
    name_sort: { type: "text" },
    group_id: {
      type: "id",
      nullable: true,
      references: "product_group",
      specName: "grup_id",
    },
    brand: { type: "text", specName: "marka" },
    kind: { type: "text", specName: "urun_turu" },
    base_unit_id: {
      type: "id",
      references: "product_unit",
      specName: "ana_birim_id",
    },
    tracking: { type: "text", specName: "izleme" },
    expiry_kind: { type: "text", specName: "skt_turu" },
    shelf_life_days: {
      type: "integer",
      nullable: true,
      specName: "raf_omru_gun",
    },
    issue_rule: { type: "text", specName: "cikis_kurali" },
    serial_format: { type: "text", specName: "seri_bicimi" },
    has_variants: { type: "boolean", specName: "secenekli" },
    vat_rate: {
      type: "integer",
      nullable: true,
      scale: "pct2",
      specName: "kdv_orani",
    },
    vat_inclusive: { type: "boolean", specName: "kdv_dahil" },
    currency: { type: "text", specName: "para_birimi" },
    track_stock: { type: "boolean", specName: "stok_takibi" },
    otv_kind: { type: "text", nullable: true, specName: "otv_turu" },
    otv_rate: {
      type: "integer",
      nullable: true,
      scale: "pct2",
      specName: "otv_orani",
    },
    otv_per_unit: {
      type: "integer",
      nullable: true,
      scale: "price4",
      specName: "otv_tutari",
    },
    otv_code: { type: "text", nullable: true, specName: "otv_kodu" },
    withholding_code: {
      type: "text",
      nullable: true,
      specName: "tevkifat_kodu",
    },
    exemption_code: { type: "text", nullable: true, specName: "istisna_kodu" },
    withholding_tax_rate: {
      type: "integer",
      nullable: true,
      scale: "pct2",
      specName: "stopaj_orani",
    },
    weight_g: { type: "integer", nullable: true, specName: "agirlik_gram" },
    description: { type: "text", specName: "aciklama" },
    status: { type: "text", specName: "durum" },
    // @handijitcom/domain-custom-field's host columns (`customValueColumns()`).
    custom_json: { type: "json", specName: "ozel_alanlar" },
    custom_search: { type: "text" },
    parts_changes: { type: "integer" },
    // Step 3 (2.2.0).
    support_days: {
      type: "integer",
      nullable: true,
      specName: "destek_suresi_gun",
    },
    quality_class: {
      type: "text",
      nullable: true,
      specName: "parca_kalite_sinifi",
    },
    // Step 4 (2.3.0).
    work_type: { type: "text", nullable: true, specName: "is_turu" },
    work_hours: { type: "integer", nullable: true, specName: "sure_saat" },
  },
  search: ["code", "name", "brand", "custom_search"],
  description:
    "A product card: its code, name, group, base unit, tracking and expiry rules, taxes (VAT, ÖTV, withholding, exemption, stopaj), price currency, support period, part quality class and custom fields.",
});

const productAxis = defineTable({
  name: "product_product_axis",
  prefix: PREFIX,
  class: "main",
  columns: {
    product_id: { type: "id", references: "product_product" },
    axis_id: { type: "id", references: "product_axis" },
    sort: { type: "integer" },
  },
  description:
    "An axis a product's variants are made of, in the product's order.",
});

const variant = defineTable({
  name: "product_variant",
  prefix: PREFIX,
  class: "main",
  columns: {
    product_id: {
      type: "id",
      references: "product_product",
      specName: "urun_id",
    },
    sku: { type: "text", specName: "stok_kodu" },
    sku_key: { type: "text", businessKey: "sku" },
    label: { type: "text", specName: "secenek_etiketi" },
    axis_values: { type: "json", specName: "eksen_degerleri" },
    purchase_price: {
      type: "integer",
      nullable: true,
      scale: "price4",
      specName: "alis_fiyati",
    },
    sale_price: {
      type: "integer",
      nullable: true,
      scale: "price4",
      specName: "satis_fiyati",
    },
    status: { type: "text", specName: "durum" },
    sort: { type: "integer" },
    // Step 5 (3.2.0).
    scale_plu: { type: "integer", nullable: true, specName: "terazi_kodu" },
  },
  description:
    "A variant of a product (its stock code, axis values and prices): what is counted, priced and moved.",
});

const productUnit = defineTable({
  name: "product_product_unit",
  prefix: PREFIX,
  class: "main",
  columns: {
    product_id: { type: "id", references: "product_product" },
    unit_id: { type: "id", references: "product_unit", specName: "birim_id" },
    factor: { type: "integer", scale: "qty4", specName: "carpan" },
    is_purchase_default: { type: "boolean", specName: "alis_varsayilani" },
    is_sale_default: { type: "boolean", specName: "satis_varsayilani" },
  },
  description:
    "A unit of one product beside its base unit and how many base units it holds (1 koli = 12 adet).",
});

const barcode = defineTable({
  name: "product_barcode",
  prefix: PREFIX,
  class: "main",
  columns: {
    code: { type: "text", specName: "barkod" },
    code_key: { type: "text", businessKey: "code" },
    variant_id: { type: "id", references: "product_variant" },
    product_unit_id: {
      type: "id",
      nullable: true,
      references: "product_product_unit",
      specName: "birim_id",
    },
    kind: { type: "text", specName: "barkod_turu" },
    supplier_type: { type: "text", nullable: true },
    supplier_id: { type: "id", nullable: true, specName: "tedarikci_id" },
  },
  description:
    "A barcode of a variant, in its base unit or in a product unit (a carton barcode); unique among live barcodes.",
});

const productCode = defineTable({
  name: "product_product_code",
  prefix: PREFIX,
  class: "main",
  columns: {
    product_id: { type: "id", references: "product_product" },
    kind: { type: "text", specName: "kod_turu" },
    code: { type: "text", specName: "kod" },
    code_key: { type: "text" },
    note: { type: "text", specName: "not" },
    account_type: { type: "text", nullable: true },
    account_id: { type: "id", nullable: true, specName: "hesap_id" },
  },
  description:
    "An OEM, equivalent, manufacturer, supplier or old code of a product; found by search and lookups.",
});

const component = defineTable({
  name: "product_component",
  prefix: PREFIX,
  class: "main",
  columns: {
    product_id: { type: "id", references: "product_product" },
    part_id: {
      type: "id",
      references: "product_product",
      specName: "parca_id",
    },
    quantity: { type: "integer", scale: "qty4", specName: "miktar" },
    sort: { type: "integer" },
  },
  description:
    "A part a service or labour card brings along, with its quantity (the part's price is its own).",
});

const flag = defineTable({
  name: "product_flag",
  prefix: PREFIX,
  class: "main",
  columns: {
    product_id: { type: "id", references: "product_product" },
    flag: { type: "text", specName: "isaret" },
  },
  description:
    "A name the program marks a card with (alcohol, tobacco, a cold chain); once per card.",
});

const barcodeRule = defineTable({
  name: "product_barcode_rule",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "kural_adi" },
    prefix: { type: "text", specName: "onek" },
    item_digits: { type: "integer", specName: "plu_hanesi" },
    value_digits: { type: "integer", specName: "deger_hanesi" },
    decimals: { type: "integer", specName: "ondalik" },
    measure: { type: "text", specName: "olcu" },
  },
  description:
    "How a scale's EAN-13 labels are read: the prefix (unique among live rules), the PLU's and the value's digits, a weight or a price.",
});

const supplierItem = defineTable({
  name: "product_supplier_item",
  prefix: PREFIX,
  class: "main",
  columns: {
    supplier_type: { type: "text", nullable: true },
    supplier_id: { type: "id", nullable: true, specName: "tedarikci_id" },
    kind: { type: "text" },
    code: { type: "text", specName: "tedarikci_kodu" },
    code_key: { type: "text" },
    variant_id: { type: "id", references: "product_variant" },
    product_unit_id: {
      type: "id",
      nullable: true,
      references: "product_product_unit",
    },
  },
  description:
    "What a supplier (or every supplier) calls a variant, by its own code or by an item name, and in which unit.",
});

const unitAlias = defineTable({
  name: "product_unit_alias",
  prefix: PREFIX,
  class: "main",
  columns: {
    unit_code: { type: "text", specName: "birim_kodu" },
    unit_code_key: { type: "text", businessKey: "unit_code" },
    unit_id: { type: "id", references: "product_unit" },
  },
  description:
    "A unit code outside GİB's list (NIU, BX) and the unit the user said it is.",
});

const priceList = defineTable({
  name: "product_price_list",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "liste_adi" },
    name_key: { type: "text", businessKey: "name" },
    name_sort: { type: "text" },
    currency: { type: "text", specName: "para_birimi" },
    vat_inclusive: { type: "boolean", specName: "kdv_dahil" },
    valid_from: { type: "date", nullable: true, specName: "baslangic" },
    valid_to: { type: "date", nullable: true, specName: "bitis" },
  },
  search: ["name"],
  description:
    "A price list: its name (unique among live lists), currency, whether its prices include VAT, and the days it holds.",
});

const priceListLine = defineTable({
  name: "product_price_list_line",
  prefix: PREFIX,
  class: "main",
  columns: {
    price_list_id: {
      type: "id",
      references: "product_price_list",
      specName: "liste_id",
    },
    product_id: {
      type: "id",
      references: "product_product",
      specName: "urun_id",
    },
    price: { type: "integer", scale: "price4", specName: "fiyat" },
    min_quantity: { type: "integer", scale: "qty4", specName: "en_az_miktar" },
    discount_rate: {
      type: "integer",
      scale: "pct2",
      specName: "iskonto_orani",
    },
    valid_from: { type: "date", nullable: true, specName: "baslangic" },
    valid_to: { type: "date", nullable: true, specName: "bitis" },
  },
  description:
    "A product's price per base unit on a list, from a least quantity, with a discount and its own days within the list's.",
});

const searchRow = defineTable({
  name: "product_search_row",
  prefix: PREFIX,
  class: "auxiliary",
  columns: {
    rowid: { type: "integer" },
    product_id: { type: "id" },
  },
  key: ["rowid"],
  description:
    "This installation's integer key of a product in the full-text index (explicit, so a VACUUM keeps it).",
});

/** Every table of the module, in sync order (a referenced table before its referrers). */
const PRODUCT_TABLES = Object.freeze({
  unit,
  group,
  axis,
  axisValue,
  product,
  productAxis,
  variant,
  productUnit,
  barcode,
  productCode,
  component,
  flag,
  barcodeRule,
  supplierItem,
  unitAlias,
  priceList,
  priceListLine,
  searchRow,
  schema: schemaTable(PREFIX),
});

export { PRODUCT_TABLES };
