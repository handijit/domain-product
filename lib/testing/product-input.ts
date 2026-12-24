import type { BarcodeInput, ProductInput } from "@handijitcom/domain-product";
import { systemUnitId } from "@handijitcom/domain-product/sqlite";

/** What `productInput` may change of the card it builds. */
type ProductInputOptions = Partial<Omit<ProductInput, "code">> & {
  /** A barcode of the single variant, in the base unit. */
  barcode?: string;
};

/**
 * A product card for a test: "Ürün <code>",
 * in Adet, one variant whose stock code is the code (key `default`), no VAT rate of its own. Any field may be
 * replaced; `barcode` adds one base-unit barcode to the single variant.
 */
const productInput = (
  code: string,
  { barcode, ...options }: ProductInputOptions = {}
): ProductInput => {
  const barcodes: BarcodeInput[] = [...(options.barcodes ?? [])];
  if (barcode !== undefined)
    barcodes.push({ code: barcode, variantKey: "default", unitId: null });
  return {
    id: null,
    code,
    name: `Ürün ${code}`,
    baseUnitId: systemUnitId("adet"),
    variants: [{ id: null, key: "default", sku: code, status: "active" }],
    ...options,
    barcodes,
  };
};

export type { ProductInputOptions };
export default productInput;
