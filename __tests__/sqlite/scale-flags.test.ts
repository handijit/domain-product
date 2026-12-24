import { DatabaseSync } from "node:sqlite";

import {
  createDataContext,
  migrateDataTables,
  migrateModule,
} from "@handijitcom/data/sqlite";
import { describe, expect, it } from "vitest";

import { ean13CheckDigit, isProductError, readScaleLabel } from "../../lib";
import type { BarcodeRuleInput, ProductError } from "../../lib";
import {
  createProductService,
  migrateProductSchema,
  PRODUCT_SCHEMA_STEPS,
} from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, p, pct, q, unit } from "../support/db";

// 3.2.0: a till's scale labels (rules, PLU), and the names a program marks cards with.

const refusal = (work: () => unknown): ProductError => {
  try {
    work();
  } catch (error) {
    if (isProductError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

const WEIGHT: BarcodeRuleInput = {
  id: null,
  name: "Tartı (gram)",
  prefix: "27",
  itemDigits: 5,
  valueDigits: 5,
  decimals: 3,
  measure: "weight",
};
const PRICE: BarcodeRuleInput = {
  ...WEIGHT,
  name: "Tartı (tutar)",
  prefix: "28",
  decimals: 2,
  measure: "price",
};

/** A label as a scale prints it. */
const label = (twelve: string): string => `${twelve}${ean13CheckDigit(twelve)}`;

/** A card weighed by `symbol`, with a PLU. */
const weighed = (
  service: ReturnType<typeof openService>["service"],
  code: string,
  scalePlu: number,
  symbol = "kg"
) =>
  service.products.save(
    productInput(code, {
      baseUnitId: unit(symbol),
      variants: [
        {
          id: null,
          key: "default",
          sku: code,
          salePrice: p(1_000_000),
          scalePlu,
        },
      ],
    })
  );

describe("a scale's label", () => {
  it("reads a weight in the product's base unit and a price in kuruş, whatever zeros pad the PLU", () => {
    const { service } = openService();
    const weight = service.barcodes.rules.save(WEIGHT);
    const price = service.barcodes.rules.save(PRICE);
    const cheese = weighed(service, "PEY", 7);
    weighed(service, "SAF", 42, "g");
    expect(service.barcodes.resolve(label("270000701235"))).toMatchObject({
      found: true,
      matchedBy: "barcode",
      productId: cheese,
      unitSymbol: "kg",
      factor: 10_000,
      salePrice: 1_000_000,
      label: {
        ruleId: weight,
        measure: "weight",
        plu: 7,
        units: 1235,
        decimals: 3,
        quantity: 12_350,
        amount: null,
      },
    });
    // 0,005 kg of a card kept in grams is 5 g.
    expect(service.barcodes.resolve(label("270004200005")).label).toMatchObject(
      { quantity: 50_000, amount: null }
    );
    expect(service.barcodes.resolve(label("280000704590"))).toMatchObject({
      productId: cheese,
      label: { ruleId: price, quantity: null, amount: 4590 },
    });
  });

  it("rounds half away from zero to the kuruş and to the ten-thousandth of a gram's unit", () => {
    const { service } = openService();
    service.barcodes.rules.save({ ...PRICE, decimals: 3 });
    service.barcodes.rules.save({ ...WEIGHT, decimals: 5 });
    weighed(service, "PEY", 7);
    const read = (twelve: string) =>
      service.barcodes.resolve(label(twelve)).label;
    expect(read("280000712344")?.amount).toBe(1234);
    expect(read("280000712345")?.amount).toBe(1235);
    expect(read("270000712344")?.quantity).toBe(1234);
    expect(read("270000712345")?.quantity).toBe(1235);
    expect(read("270000700000")?.quantity).toBe(0);
  });

  it("weighs a card by its own kilogram or gram unit, and tells one that is not weighed", () => {
    const { service } = openService();
    service.barcodes.rules.save(WEIGHT);
    const input = (code: string, scalePlu: number, units: object[]) =>
      productInput(code, {
        units: units as never,
        variants: [{ id: null, key: "default", sku: code, scalePlu }],
      });
    // 1 kg = 8 adet; 1 g = 0,5 adet; no weight at all.
    service.products.save(
      input("KG", 1, [{ unitId: unit("kg"), factor: q(80_000) }])
    );
    service.products.save(
      input("G", 2, [{ unitId: unit("g"), factor: q(5_000) }])
    );
    service.products.save(input("YOK", 3, []));
    const quantity = (plu: number) =>
      service.barcodes.resolve(label(`27${String(plu).padStart(5, "0")}00500`));
    expect(quantity(1).label?.quantity).toBe(40_000);
    expect(quantity(2).label?.quantity).toBe(2_500_000);
    expect(quantity(3)).toMatchObject({
      found: true,
      label: { quantity: null },
    });
  });

  it("takes only a correct check digit, and names an unknown PLU", () => {
    const { service } = openService();
    service.barcodes.rules.save(WEIGHT);
    weighed(service, "PEY", 7);
    const good = label("270000701235");
    const wrong = `${good.slice(0, 12)}${String((Number(good[12]) + 1) % 10)}`;
    expect(service.barcodes.resolve(wrong)).toEqual({
      found: false,
      code: wrong,
      label: null,
    });
    const unknown = label("270000801235");
    expect(service.barcodes.resolve(unknown)).toMatchObject({
      found: false,
      code: unknown,
      label: { plu: 8, units: 1235, quantity: null },
    });
    expect(service.barcodes.resolve(label("290000701235")).label).toBeNull();
    expect(service.barcodes.resolve("").label).toBeNull();
  });

  it("finds a stored barcode, stock code or card code before any rule", () => {
    const { service } = openService();
    service.barcodes.rules.save({ ...WEIGHT, prefix: "2", valueDigits: 6 });
    weighed(service, "PEY", 90_000);
    const internal = service.barcodes.generateInternal();
    const pen = service.products.save(
      productInput("KLM", { barcode: internal })
    );
    expect(service.barcodes.resolve(internal)).toMatchObject({
      productId: pen,
      label: null,
    });
    expect(service.barcodes.resolve("klm", "sale")).toMatchObject({
      productId: pen,
      matchedBy: "sku",
      label: null,
    });
    // The PLU's variant is found by itself, not by a barcode that spells its stock code.
    service.products.save(productInput("X", { barcode: "PEY" }));
    expect(service.barcodes.resolve(label("290000001000"))).toMatchObject({
      code: "PEY",
      label: { plu: 90_000 },
    });
  });

  it("reads by the longest of nested prefixes, in any order of the rules", () => {
    const short = { ...WEIGHT, prefix: "27" };
    const long = { ...PRICE, prefix: "270", itemDigits: 4 };
    for (const rules of [
      [short, long],
      [long, short],
    ]) {
      expect(readScaleLabel(label("270000701235"), rules)).toEqual({
        rule: long,
        plu: 7,
        units: 1235,
      });
      expect(readScaleLabel(label("271000701235"), rules)?.rule).toBe(short);
    }
  });
});

describe("the rules of a scale's labels", () => {
  it("are listed by prefix, changed under their lock and removed", () => {
    const { service } = openService();
    const price = service.barcodes.rules.save(PRICE);
    const weight = service.barcodes.rules.save(WEIGHT);
    expect(service.barcodes.rules.list()).toEqual([
      { ...WEIGHT, id: weight, version: 1 },
      { ...PRICE, id: price, version: 1 },
    ]);
    service.barcodes.rules.save({ ...WEIGHT, id: weight, name: "Kantar" });
    expect(() =>
      service.barcodes.rules.save({ ...WEIGHT, id: weight, version: 1 })
    ).toThrow();
    service.barcodes.rules.remove(weight);
    expect(service.barcodes.rules.list().map((rule) => rule.id)).toEqual([
      price,
    ]);
    // A removed rule's prefix is free again.
    service.barcodes.rules.save(WEIGHT);
    expect(refusal(() => service.barcodes.rules.remove(weight)).code).toBe(
      "NOT_FOUND"
    );
    expect(
      refusal(() =>
        service.barcodes.rules.save({ ...PRICE, id: weight, prefix: "29" })
      ).code
    ).toBe("NOT_FOUND");
  });

  it("refuses a second rule of a prefix and a layout that makes no EAN-13", () => {
    const { service } = openService();
    service.barcodes.rules.save(WEIGHT);
    const fields = (input: Partial<BarcodeRuleInput>) =>
      refusal(() => service.barcodes.rules.save({ ...WEIGHT, ...input }))
        .fields;
    expect(fields({ measure: "price" })).toEqual([
      {
        field: "prefix",
        message: "Bu önekle bir kural var. O kuralı düzeltin.",
      },
    ]);
    for (const [input, named] of [
      [{ prefix: "86" }, ["prefix"]],
      [{ prefix: "2A" }, ["prefix"]],
      [{ prefix: "26", name: " " }, ["name"]],
      [{ prefix: "26", itemDigits: 6 }, ["itemDigits"]],
      [{ prefix: "26", itemDigits: 0, valueDigits: 10 }, ["itemDigits"]],
      [
        { prefix: "26", itemDigits: 10, valueDigits: 0, decimals: 0 },
        ["itemDigits"],
      ],
      [{ prefix: "26", decimals: 6 }, ["decimals"]],
      [{ prefix: "26", decimals: -1 }, ["decimals"]],
    ] as const)
      expect(fields(input).map((issue) => issue.field)).toEqual(named);
    expect(() =>
      service.barcodes.rules.save({ ...WEIGHT, measure: "length" as never })
    ).toThrow(TypeError);
    expect(() =>
      service.barcodes.rules.save({ ...WEIGHT, prefix: 27 as never })
    ).toThrow(TypeError);
  });
});

describe("a variant's PLU", () => {
  it("is one live variant's, is kept by a save that leaves it out and freed with its card", () => {
    const { service } = openService();
    const cheese = weighed(service, "PEY", 7);
    expect(refusal(() => weighed(service, "ZEY", 7)).fields).toEqual([
      {
        field: "variants.default.scalePlu",
        message: '7 terazi kodu "Ürün PEY" ürününde kayıtlı.',
      },
    ]);
    for (const scalePlu of [0, 1.5, 10_000_000_000])
      expect(refusal(() => weighed(service, "ZEY", scalePlu)).fields).toEqual([
        {
          field: "variants.default.scalePlu",
          message:
            "Terazi kodu (PLU) 1 ile 9.999.999.999 arasında tam sayı olmalı.",
        },
      ]);
    const card = service.products.get(cheese)!;
    const { scalePlu, ...variant } = card.variants[0]!;
    expect(scalePlu).toBe(7);
    service.products.save({ ...card, name: "Peynir", variants: [variant] });
    const kept = service.products.get(cheese)!.variants[0]!;
    expect(kept.scalePlu).toBe(7);
    expect(service.variants.get(kept.id)?.scalePlu).toBe(7);
    service.products.remove([cheese]);
    weighed(service, "ZEY", 7);
  });

  it("swaps between two variants of a card, and tells of a variant that lost its own", () => {
    const { service, log } = openService();
    const id = service.products.save(
      productInput("M", {
        variants: [
          { id: null, key: "a", sku: "M-A", scalePlu: 1 },
          { id: null, key: "b", sku: "M-B", scalePlu: 2 },
        ],
      })
    );
    const plus = () =>
      service.products.get(id)!.variants.map((variant) => variant.scalePlu);
    const card = service.products.get(id)!;
    const [a, b] = card.variants as [
      (typeof card.variants)[number],
      (typeof card.variants)[number],
    ];
    service.products.save({
      ...card,
      variants: [
        { ...a, scalePlu: 2 },
        { ...b, scalePlu: 1 },
      ],
    });
    expect(plus()).toEqual([2, 1]);
    log.clear();
    const swapped = service.products.get(id)!;
    service.products.save({
      ...swapped,
      variants: [
        { ...swapped.variants[0]!, scalePlu: null },
        swapped.variants[1]!,
      ],
    });
    expect(plus()).toEqual([null, 1]);
    expect(log.of("product.variant.saved")).toHaveLength(1);
    // Twice on one card, once as another variant's kept one.
    const now = service.products.get(id)!;
    const { scalePlu, ...silent } = now.variants[1]!;
    expect(scalePlu).toBe(1);
    expect(
      refusal(() =>
        service.products.save({
          ...now,
          variants: [{ ...now.variants[0]!, scalePlu: 1 }, silent],
        })
      ).fields
    ).toEqual([
      {
        field: `variants.${silent.key}.scalePlu`,
        message: "1 terazi kodu iki kez yazılmış.",
      },
    ]);
    expect(
      refusal(() =>
        service.products.save({
          ...now,
          variants: now.variants.map((variant) => ({
            ...variant,
            scalePlu: 5,
          })),
        })
      ).fields
    ).toHaveLength(1);
  });
});

describe("the names a card is marked with", () => {
  it("are kept, replaced and cleared, filter the list and go with the card", () => {
    const { service, db } = openService({ flags: ["alcohol", "tobacco"] });
    const wine = service.products.save(
      productInput("SRP", { flags: ["tobacco", "alcohol", "alcohol"] })
    );
    const pen = service.products.save(productInput("KLM"));
    expect(service.products.get(wine)!.flags).toEqual(["alcohol", "tobacco"]);
    expect(service.products.flags(pen)).toEqual([]);
    const { flags, version, ...rest } = service.products.get(wine)!;
    expect(flags).toHaveLength(2);
    service.products.save({ ...rest, name: "Şarap" });
    expect(service.products.flags(wine)).toEqual(["alcohol", "tobacco"]);
    service.products.save({ ...rest, flags: ["alcohol"] });
    expect(service.products.flags(wine)).toEqual(["alcohol"]);
    // A change of the marks alone moves the card's version.
    expect(service.products.get(wine)!.version).toBeGreaterThan(version + 1);
    const listed = (flag: string | string[] | null) =>
      service.products.list({ flag }).rows.map((row) => row.code);
    expect(listed("alcohol")).toEqual(["SRP"]);
    expect(listed(["tobacco"])).toEqual([]);
    expect(listed([])).toEqual([]);
    expect(listed(null)).toEqual(["KLM", "SRP"]);
    service.products.remove([wine]);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM product_flag WHERE deleted_at IS NULL"
        )
        .get()
    ).toEqual({ n: 0 });
  });

  it("are only the program's own", () => {
    const { service } = openService();
    expect(() =>
      service.products.save(productInput("X", { flags: ["alcohol"] }))
    ).toThrow(TypeError);
    expect(() => service.products.list({ flag: "alcohol" })).toThrow(TypeError);
    expect(() => openService({ flags: ["Alkol"] })).toThrow(TypeError);
  });
});

describe("schema step 5", () => {
  it("adds to a 3.1 file without touching its rows", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateDataTables(db);
    migrateModule(db, {
      name: "product",
      steps: PRODUCT_SCHEMA_STEPS.slice(0, 4),
    });
    const at = "2026-12-01T00:00:00.000Z";
    const product = "0193a3c4-7e21-7a3b-9c4d-0000000000b1";
    db.prepare(
      "INSERT INTO product_product (id, version, created_at, updated_at, code, code_key, name, base_unit_id) VALUES (?, 3, ?, ?, 'A', 'a', 'A', ?)"
    ).run(product, at, at, unit("kg"));
    db.prepare(
      "INSERT INTO product_variant (id, version, created_at, updated_at, product_id, sku, sku_key) VALUES (?, 2, ?, ?, ?, 'A', 'a')"
    ).run("0193a3c4-7e21-7a3b-9c4d-0000000000c1", at, at, product);
    expect(migrateProductSchema(db)).toEqual({ from: 4, to: 7 });
    const service = createProductService(createDataContext(db), {
      companyRate: () => pct(2000),
    });
    const card = service.products.get(product as never)!;
    expect(card).toMatchObject({
      version: 3,
      flags: [],
      variants: [{ version: 2, scalePlu: null }],
    });
    service.products.save({
      ...card,
      variants: [{ ...card.variants[0]!, scalePlu: 7 }],
    });
    service.barcodes.rules.save(WEIGHT);
    expect(service.barcodes.resolve(label("270000701235")).found).toBe(true);
    db.close();
  });
});
