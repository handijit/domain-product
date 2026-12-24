import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";
import * as testing from "../lib/testing";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12): a name missing
// or added here is a breaking change or a new feature, never an accident.

const PURE_EXPORTS = [
  "BARCODE_KINDS",
  "BARCODE_RULE_MEASURES",
  "BASE_FACTOR",
  "ACCOUNT_TYPE",
  "EXPIRY_KINDS",
  "INTERNAL_BARCODE_SERIES",
  "ISSUE_RULES",
  "MAX_AXES",
  "MAX_SCALE_PLU",
  "MAX_UNIT_DECIMALS",
  "MAX_VARIANTS",
  "PART_QUALITY_CLASSES",
  "PRODUCT_CODE_KINDS",
  "PRODUCT_CODE_SERIES",
  "PRODUCT_FIELDS",
  "PRODUCT_KINDS",
  "PRODUCT_SORT_FIELDS",
  "SEED_AXES",
  "SERIAL_FORMATS",
  "STATUSES",
  "STOCKLESS_KINDS",
  "SUPPLIER_ITEM_KINDS",
  "SYSTEM_UNITS",
  "TRACKING_KINDS",
  "UNIT_KINDS",
  "PRODUCT_TEXTS",
  "ProductError",
  "combinationCount",
  "combinations",
  "defaultSku",
  "ean13CheckDigit",
  "fillText",
  "internalEan13",
  "invalidFields",
  "isProductError",
  "isValidEan13",
  "mergeProductTexts",
  "readScaleLabel",
  "replaceFirstCode",
  "reviveProductError",
  "unitCodeOf",
  "variantGrid",
  "variantKey",
  "variantLabel",
  "vatText",
] as const;

const SQLITE_EXPORTS = [
  "SEED_AT",
  "SEED_IDS",
  "PRODUCT_MODULE",
  "PRODUCT_SCHEMA_STEPS",
  "PRODUCT_SCHEMA_SQL",
  "PRODUCT_SCHEMA_VERSION",
  "PRODUCT_TABLES",
  "createProductService",
  "dropInheritedVatRates",
  "fixedId",
  "migrateProductSchema",
  "productRecord",
  "productSearchText",
  "seedAxisId",
  "seedAxisValueId",
  "systemUnitId",
  "productSchemaVersion",
] as const;

const TESTING_EXPORTS = ["createEventLog", "productInput"] as const;

describe("public entry points", () => {
  test("should expose exactly the documented surface of each entry", () => {
    expect(Object.keys(pure).sort()).toEqual([...PURE_EXPORTS].sort());
    expect(Object.keys(sqlite).sort()).toEqual([...SQLITE_EXPORTS].sort());
    expect(Object.keys(testing).sort()).toEqual([...TESTING_EXPORTS].sort());
  });

  test("should work through the barrels", () => {
    expect(pure.isValidEan13(pure.internalEan13("2900000", 1))).toBe(true);
    expect(pure.SYSTEM_UNITS).toHaveLength(17);
    expect(sqlite.PRODUCT_SCHEMA_VERSION).toBe(7);
    expect(sqlite.systemUnitId("adet")).toBe(sqlite.SEED_IDS.units[0]);
    expect(testing.productInput("A").variants).toHaveLength(1);
  });

  test("should keep the shipped lists as the 1.x file has them", () => {
    expect(pure.SYSTEM_UNITS.map((unit) => unit.symbol)).toEqual([
      "adet",
      "kg",
      "g",
      "m",
      "cm",
      "m²",
      "lt",
      "ml",
      "koli",
      "paket",
      "kutu",
      "çift",
      "takım",
      "top",
      "rulo",
      "palet",
      "düzine",
    ]);
    expect(
      pure.SEED_AXES.map((axis) => [axis.name, axis.values.length])
    ).toEqual([
      ["Beden", 6],
      ["Renk", 8],
      ["Numara", 0],
      ["Ölçü", 0],
    ]);
    expect(pure.PRODUCT_CODE_SERIES).toEqual({
      key: "product.product",
      prefix: "U",
      width: 6,
    });
    expect(pure.INTERNAL_BARCODE_SERIES).toEqual({
      key: "product.internal_barcode",
      prefix: "2900000",
    });
    expect(sqlite.SEED_IDS.values).toHaveLength(14);
    expect(Object.isFrozen(sqlite.SEED_IDS)).toBe(true);
    expect(Object.isFrozen(sqlite.PRODUCT_TABLES)).toBe(true);
  });
});
