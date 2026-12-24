import type { DataContext } from "@handijitcom/data/sqlite";

import type {
  ProductId,
  ProductVat,
  VatPurpose,
} from "@handijitcom/domain-product";

import { createAxes, createGroups, createUnits } from "./catalog";
import type { AxesPart, GroupsPart, UnitsPart } from "./catalog";
import { createBarcodeRules } from "./barcode-rules";
import type { BarcodeRulesPart } from "./barcode-rules";
import { createCodes } from "./codes";
import type { CodesPart } from "./codes";
import { makeInternals } from "./context";
import type { ProductServiceOptions } from "./context";
import { createLookups } from "./lookups";
import type { LookupsPart } from "./lookups";
import { createPriceLists } from "./price-lists";
import type { PriceListsPart } from "./price-lists";
import { createProducts } from "./products";
import type { ProductsPart } from "./products";
import { createProductSearch } from "./search";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";
import type { VatResolver } from "./vat";

/** The product card's service face (`createProductService`). */
type ProductService = {
  readonly units: UnitsPart;
  readonly groups: GroupsPart;
  readonly axes: AxesPart;
  readonly products: Omit<ProductsPart, "variantRows">;
  readonly variants: {
    /** A live variant with its product's line fields; null when it is gone. */
    readonly get: LookupsPart["getVariant"];
    /** A goods receipt's last purchase price left on the card (before VAT, per base unit). */
    readonly setPurchasePrice: LookupsPart["setPurchasePrice"];
    readonly setSalePrice: LookupsPart["setSalePrice"];
    /** The live variants of a card, in its order. */
    readonly list: LookupsPart["listVariants"];
    /** Variants for a line picker, best match first. */
    readonly pick: LookupsPart["pick"];
  };
  readonly barcodes: {
    /** A scanned or typed code: a barcode, then a stock code, then a product code. */
    readonly lookup: LookupsPart["lookup"];
    /** A scan: what `lookup` finds, else a scale label by its rule and PLU. */
    readonly resolve: BarcodeRulesPart["resolve"];
    /** The rules the shop's scale labels are read with. */
    readonly rules: Omit<BarcodeRulesPart, "resolve">;
    /** Links an unknown code to a variant, in a unit of its product. */
    readonly link: LookupsPart["link"];
    readonly unlink: LookupsPart["unlink"];
    /** A new internal EAN-13 no live barcode has. */
    readonly generateInternal: LookupsPart["generateInternal"];
  };
  readonly codes: CodesPart & {
    /** The live cards holding a code, optionally of one kind or one supplier's. */
    readonly find: LookupsPart["findCode"];
  };
  readonly supplierItems: {
    readonly match: LookupsPart["matchSupplierItem"];
    readonly remember: LookupsPart["rememberSupplierItem"];
  };
  readonly unitAliases: {
    readonly resolve: LookupsPart["resolveUnitAlias"];
    readonly remember: LookupsPart["rememberUnitAlias"];
    readonly list: LookupsPart["listUnitAliases"];
  };
  readonly convert: {
    readonly toBase: LookupsPart["toBase"];
    readonly fromBase: LookupsPart["fromBase"];
  };
  /** Price lists, their lines, and a line's price (`catalog.priceList`, `catalog.resolvePrice`). */
  readonly priceLists: PriceListsPart;
  readonly vat: {
    /** The rate a new line of a live card takes and its source; null when the card is gone. */
    readonly of: (
      productId: ProductId,
      purpose: VatPurpose
    ) => ProductVat | null;
    /** The same over a card the engine read itself (its own list query). */
    readonly resolve: VatResolver;
  };
  readonly search: {
    /** The products a query finds, best first; null when nothing is searchable. */
    readonly products: (query: string, limit?: number) => ProductId[] | null;
    /** Writes every live product into the index again; answers how many. */
    readonly rebuild: () => number;
  };
};

/**
 * The product card's service face (data contract §3.2, stock extraction §5.1) over one file's
 * data context, `migrateProductSchema` having run. Every write goes through `@handijitcom/data`'s record
 * store (common columns, the optimistic lock, soft delete, the journal) in the context's
 * transaction, and tells `onEvent` inside it; a refusal is an `ProductError`.
 */
const createProductService = (
  context: DataContext,
  options: ProductServiceOptions
): ProductService & SubjectMover => {
  const x = makeInternals(context, options);
  const search = createProductSearch(x);
  const units = createUnits(x);
  const groups = createGroups(x);
  const axes = createAxes(x, search);
  const products = createProducts(x, search, axes.list);
  const lookups = createLookups(x, search, products);
  const rules = createBarcodeRules(x, lookups);
  const codes = createCodes(x, search);
  const priceLists = createPriceLists(x);
  return Object.freeze({
    ...createSubjectMover(x),
    units: Object.freeze({
      list: units.list,
      save: units.save,
      remove: units.remove,
    }),
    groups: Object.freeze({
      list: groups.list,
      tree: groups.tree,
      save: groups.save,
      move: groups.move,
      remove: groups.remove,
    }),
    axes: Object.freeze({
      list: axes.list,
      save: axes.save,
      saveValue: axes.saveValue,
      relabel: axes.relabel,
    }),
    products: Object.freeze({
      get: products.get,
      list: products.list,
      flags: products.flags,
      save: products.save,
      setStatus: products.setStatus,
      remove: products.remove,
      restore: products.restore,
      nextCode: products.nextCode,
    }),
    variants: Object.freeze({
      get: lookups.getVariant,
      setPurchasePrice: lookups.setPurchasePrice,
      setSalePrice: lookups.setSalePrice,
      list: lookups.listVariants,
      pick: lookups.pick,
    }),
    barcodes: Object.freeze({
      lookup: lookups.lookup,
      resolve: rules.resolve,
      rules: Object.freeze({
        list: rules.list,
        save: rules.save,
        remove: rules.remove,
      }),
      link: lookups.link,
      unlink: lookups.unlink,
      generateInternal: lookups.generateInternal,
    }),
    codes: Object.freeze({
      list: codes.list,
      save: codes.save,
      remove: codes.remove,
      find: lookups.findCode,
    }),
    supplierItems: Object.freeze({
      match: lookups.matchSupplierItem,
      remember: lookups.rememberSupplierItem,
    }),
    unitAliases: Object.freeze({
      resolve: lookups.resolveUnitAlias,
      remember: lookups.rememberUnitAlias,
      list: lookups.listUnitAliases,
    }),
    convert: Object.freeze({
      toBase: lookups.toBase,
      fromBase: lookups.fromBase,
    }),
    priceLists: Object.freeze({
      list: priceLists.list,
      get: priceLists.get,
      save: priceLists.save,
      remove: priceLists.remove,
      restore: priceLists.restore,
      lines: priceLists.lines,
      saveLine: priceLists.saveLine,
      removeLine: priceLists.removeLine,
      resolve: priceLists.resolve,
    }),
    vat: Object.freeze({
      of: (productId: ProductId, purpose: VatPurpose) =>
        products.get(productId)?.vat[purpose] ?? null,
      resolve: x.vat,
    }),
    search: Object.freeze({
      products: search.match,
      rebuild: search.rebuild,
    }),
  });
};

export { createProductService };
export type { ProductService, ProductServiceOptions };
