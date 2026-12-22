import type { Id } from "@handijitcom/data";
import type { Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import { describe, expect, expectTypeOf, test } from "vitest";

import { isProductError, ProductError, variantKey } from "../lib/index";
import type {
  AccountId,
  LookupResult,
  ProductCodeKind,
  ProductId,
  SerialFormat,
  ProductEvent,
  ProductEventType,
  VariantId,
} from "../lib/index";
import { createProductService } from "../lib/sqlite";
import type { ProductService, SubjectMover } from "../lib/sqlite";
import { createEventLog, productInput } from "../lib/testing";
import { openService } from "./support/db";

describe("type surface", () => {
  test("should brand the ids by entity and keep them plain strings", () => {
    expectTypeOf<ProductId>().toEqualTypeOf<Id<"product.product">>();
    expectTypeOf<VariantId>().not.toEqualTypeOf<ProductId>();
    expectTypeOf<AccountId>().toEqualTypeOf<Id<"party.account">>();
    expectTypeOf<ProductId>().toExtend<string>();
  });

  test("should take a sector package's kinds and formats beside the built-in ones", () => {
    expectTypeOf<"oem">().toExtend<ProductCodeKind>();
    expectTypeOf<"vehicle_fit">().toExtend<ProductCodeKind>();
    expectTypeOf<"imei">().toExtend<SerialFormat>();
  });

  test("should narrow a lookup by whether it found something", () => {
    const { service } = openService();
    const result: LookupResult = service.barcodes.lookup("yok");
    if (result.found) {
      expectTypeOf(result.factor).toEqualTypeOf<Qty4>();
      expectTypeOf(result.salePrice).toEqualTypeOf<Price4 | null>();
      expectTypeOf(result.vatRate).toEqualTypeOf<Pct2>();
    } else expectTypeOf(result.code).toEqualTypeOf<string>();
    expect(result.found).toBe(false);
  });

  test("should narrow an error and an event by its type", () => {
    const error: unknown = new ProductError("x", "CONFLICT");
    if (isProductError(error))
      expectTypeOf(error.code).toEqualTypeOf<
        "INVALID" | "NOT_FOUND" | "CONFLICT"
      >();
    const log = createEventLog();
    expectTypeOf(log.of("product.product.saved")).toEqualTypeOf<
      Extract<ProductEvent, { type: "product.product.saved" }>[]
    >();
    expectTypeOf<"product.axis.saved">().toExtend<ProductEventType>();
    expect(log.of("product.product.saved")).toEqual([]);
  });

  test("should type the service and refuse a wrong call", () => {
    expectTypeOf(createProductService).returns.toEqualTypeOf<
      ProductService & SubjectMover
    >();
    expectTypeOf(variantKey).returns.toEqualTypeOf<string>();
    const { service } = openService();
    const card = { ...productInput("X"), variants: undefined };
    // @ts-expect-error a product card needs its variants
    expect(() => service.products.save(card)).toThrow(TypeError);
  });
});
