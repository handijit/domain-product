import { describe, expect, test } from "vitest";

import {
  combinationCount,
  combinations,
  ean13CheckDigit,
  fillText,
  internalEan13,
  isValidEan13,
} from "../lib/index";
import { productInput } from "../lib/testing";
import { createDataContext } from "@handijitcom/data/sqlite";

import { createProductService } from "../lib/sqlite";
import { NOW, openDb, openService } from "./support/db";

// One test per fixed bug, named after the wrong behaviour; each goes red with its fix reverted.

describe("1.0.0", () => {
  test("fillText filled a mark named after an Object member with that member's source", () => {
    expect(fillText("{constructor} {toString} {name}", { name: "Kalem" })).toBe(
      "{constructor} {toString} Kalem"
    );
  });

  test("ean13CheckDigit answered NaN for twelve digits given as a number", () => {
    expect(() => ean13CheckDigit(869000000001 as never)).toThrow(TypeError);
  });

  test("isValidEan13 threw a bare TypeError for thirteen digits given as a number", () => {
    expect(isValidEan13(8690000000012 as never)).toBe(false);
  });

  test("internalEan13 refused a numeric prefix with another function's sentence", () => {
    expect(() => internalEan13(2900000 as never, 1)).toThrow(
      "internalEan13: the prefix is 1 to 11 digits, received 2900000"
    );
  });

  test("combinationCount counted a value ticked twice twice, unlike combinations", () => {
    const chosen = { beden: ["s", "s", "m"] };
    expect(combinationCount(["beden"], chosen)).toBe(2);
    expect(combinationCount(["beden"], chosen)).toBe(
      combinations(["beden"], chosen, []).length
    );
  });

  test("a service saved back as goods from its own card kept no stock", () => {
    const { service } = openService();
    const id = service.products.save(productInput("S", { kind: "service" }));
    service.products.save({ ...service.products.get(id)!, kind: "stock" });
    expect(service.products.get(id)!.trackStock).toBe(true);
    // Goods keep the false they are given.
    service.products.save({ ...service.products.get(id)!, trackStock: false });
    expect(service.products.get(id)!.trackStock).toBe(false);
  });

  test("variants.pick cut the matches by name before it ranked them, losing the best one", () => {
    const { service } = openService();
    // "Zımba" is found by its barcode exactly; the two others only by a word of their names.
    service.products.save(
      productInput("A1", { name: "Ataş 8690000000012 uyumlu" })
    );
    service.products.save(
      productInput("B1", { name: "Bant 8690000000012 uyumlu" })
    );
    service.products.save(
      productInput("Z1", { name: "Zımba", barcode: "8690000000012" })
    );
    expect(
      service.variants.pick("8690000000012", 1).map((row) => row.code)
    ).toEqual(["Z1"]);
    expect(service.variants.pick("8690000000012", 3)[0]?.code).toBe("Z1");
  });

  test("a stale card's save wrote over parts another save had changed alone", () => {
    const { service } = openService();
    const id = service.products.save(productInput("V1"));
    const stale = service.products.get(id)!;
    // Another user adds a variant only: the card's own row is the same, its version moves.
    service.products.save({
      ...stale,
      variants: [...stale.variants, { id: null, key: "b", sku: "V1-B" }],
    });
    expect(service.products.get(id)!.version).toBe(stale.version + 1);
    expect(() =>
      service.products.save({ ...stale, name: "Eski kart" })
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    expect(
      service.products.get(id)!.variants.map((variant) => variant.sku)
    ).toEqual(["V1", "V1-B"]);
    // A code or a barcode written on its own moves it too.
    const before = service.products.get(id)!.version;
    service.codes.save({ id: null, productId: id, kind: "oem", code: "OEM-1" });
    service.barcodes.link({
      code: "777",
      variantId: stale.variants[0]!.id,
      unitId: null,
    });
    service.barcodes.unlink("777");
    expect(service.products.get(id)!.version).toBe(before + 3);
  });

  test("products.list counted at most 5,000 cards a search found", () => {
    const { service, db } = openService();
    const unitId = db
      .prepare("SELECT id FROM product_unit WHERE symbol = 'adet'")
      .get() as { id: string };
    const insert = db.prepare(
      `INSERT INTO product_product (id, version, created_at, updated_at, code, code_key, name, base_unit_id)
       VALUES (?, 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', ?, ?, 'Kalem', ?)`
    );
    db.exec("BEGIN");
    for (let index = 0; index < 5_002; index += 1) {
      const id = `0193a3c4-7e21-7a3b-9c4d-${index.toString(16).padStart(12, "0")}`;
      insert.run(id, `K${String(index)}`, `K${String(index)}`, unitId.id);
    }
    db.exec("COMMIT");
    expect(service.search.rebuild()).toBe(5_002);
    const page = service.products.list({ query: "kalem", limit: 5_000 });
    expect(page.total).toBe(5_002);
    expect(page.rows).toHaveLength(5_000);
    expect(
      service.products.list({ query: "kalem", after: page.next, limit: 10 })
        .rows
    ).toHaveLength(2);
  });
});

describe("2.0.1", () => {
  test("a first save undone after its words were indexed broke every later save", () => {
    let refuse = true;
    let time = NOW;
    const service = createProductService(
      createDataContext(openDb(), { now: () => (time += 1) }),
      {
        companyRate: () => 2000 as never,
        onEvent: (event) => {
          if (refuse && event.type === "product.product.saved") {
            refuse = false;
            throw new Error("hook refused");
          }
        },
      }
    );
    expect(() => service.products.save(productInput("K1"))).toThrow(
      "hook refused"
    );
    service.products.save(productInput("K2", { name: "Kurşun kalem" }));
    expect(service.products.list({ query: "kurşun" }).rows).toHaveLength(1);
  });
});
