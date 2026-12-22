import type { Id } from "@handijitcom/data";

/** A unit of measure: Adet, Kilogram, Koli (`product_unit`). */
type UnitId = Id<"product.unit">;
/** A node of the product group tree (`product_group`). */
type GroupId = Id<"product.group">;
/** A variant axis: Beden, Renk (`product_axis`). */
type AxisId = Id<"product.axis">;
/** A value of an axis: M, Siyah (`product_axis_value`). */
type AxisValueId = Id<"product.axis_value">;
/** A product card (`product_product`). */
type ProductId = Id<"product.product">;
/** An axis a product's variants are made of, in the product's order (`product_product_axis`). */
type ProductAxisId = Id<"product.product_axis">;
/** A sellable, countable variant of a product: its stock code (`product_variant`). */
type VariantId = Id<"product.variant">;
/** A unit of one product beside its base unit, with its factor: 1 Koli = 12 Adet (`product_product_unit`). */
type ProductUnitId = Id<"product.product_unit">;
/** A barcode of a variant, in its base unit or in one of the product's units (`product_barcode`). */
type BarcodeId = Id<"product.barcode">;
/** How a scale's labels are read: a prefix, the PLU's and the value's digits (`product_barcode_rule`). */
type BarcodeRuleId = Id<"product.barcode_rule">;
/** An OEM, equivalent, manufacturer, supplier or old code of a product (`product_product_code`). */
type ProductCodeId = Id<"product.product_code">;
/** What a supplier calls a variant, by code or by name (`product_supplier_item`). */
type SupplierItemId = Id<"product.supplier_item">;
/** A unit code outside GİB's list and the unit it means (`product_unit_alias`). */
type UnitAliasId = Id<"product.unit_alias">;
/** A price list: its name, currency and validity (`product_price_list`). */
type PriceListId = Id<"product.price_list">;
/** A product's price on a price list, from a least quantity, with a discount (`product_price_list_line`). */
type PriceListLineId = Id<"product.price_list_line">;
/** An account of `@handijitcom/domain-party` (a supplier), referred to without depending on it. */
type AccountId = Id<"party.account">;

export type {
  AxisId,
  AxisValueId,
  BarcodeId,
  BarcodeRuleId,
  AccountId,
  GroupId,
  PriceListId,
  PriceListLineId,
  ProductAxisId,
  ProductCodeId,
  ProductId,
  ProductUnitId,
  SupplierItemId,
  UnitAliasId,
  UnitId,
  VariantId,
};
