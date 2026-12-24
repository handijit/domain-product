import { isServiceError } from "@handijitcom/data";
import { describe, expect, it } from "vitest";

import { isProductError, ProductError } from "../../lib";
import type { ProductInput } from "../../lib";
import { createProductService } from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, p, pct, q, unit } from "../support/db";

// Ported from Stok Takip Programı 1.0's tests/unit/engine/catalog.test.ts (the product part),
// barcode-link.test.ts, factor-change.test.ts and product-remove-counted.test.ts: the same
// promises over UUIDv7 ids, Qty4 factors and Price4 prices, with the ledger's refusals given by
// the event hooks the stock ledger hooks in.

const refusedWith = (work: () => unknown): ProductError => {
  try {
    work();
  } catch (error) {
    if (isProductError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

const fieldsOf = (error: ProductError) =>
  error.fields.map((issue) => issue.field);

describe("products: the card", () => {
  it("refuses a product code, a stock code or a barcode another product holds", () => {
    const { service } = openService();
    service.products.save(productInput("A1", { barcode: "8690000000011" }));
    // Codes are unique by their folded key: "a1" is "A1".
    const sameCode = refusedWith(() =>
      service.products.save(
        productInput("a1", {
          variants: [{ id: null, key: "default", sku: "NEW" }],
        })
      )
    );
    expect(sameCode.code).toBe("INVALID");
    expect(sameCode.fields).toEqual([
      { field: "code", message: "Bu ürün kodu başka bir üründe kullanılıyor." },
    ]);
    expect(() =>
      service.products.save(productInput("B1", { barcode: "8690000000011" }))
    ).toThrow(/barkodu "Ürün A1" ürününde kayıtlı/);
    expect(() =>
      service.products.save(
        productInput("A1X", {
          variants: [{ id: null, key: "default", sku: "a1" }],
        })
      )
    ).toThrow(/stok kodu başka/);
  });

  it("finds products by any word, any code, any barcode, ignoring Turkish letters and case", () => {
    const { service } = openService();
    service.products.save(
      productInput("KRT-001", {
        name: "Işıklı Çivi Şeffaf",
        brand: "Öztürk",
        barcode: "8690000000011",
        codes: [{ kind: "oem", code: "OEM-77", note: "" }],
      })
    );
    service.products.save(productInput("KRT-002", { name: "Kalem" }));
    const find = (query: string) =>
      service.products
        .list({ query, status: "active", sort: "name" })
        .rows.map((row) => row.code);
    expect(find("isikli civi")).toEqual(["KRT-001"]);
    expect(find("ŞEFF")).toEqual(["KRT-001"]);
    expect(find("ozturk")).toEqual(["KRT-001"]);
    expect(find("8690000000011")).toEqual(["KRT-001"]);
    expect(find("oem-77")).toEqual(["KRT-001"]);
    // Turkish order: "Işıklı" (I, dotless) before "Kalem".
    expect(find("krt")).toEqual(["KRT-001", "KRT-002"]);
    expect(find("yok")).toEqual([]);
    expect(find("   ")).toEqual(["KRT-001", "KRT-002"]);
  });

  it("suggests the next free code and generates valid internal EAN-13 barcodes", () => {
    const { service } = openService();
    expect(service.products.nextCode()).toBe("U000001");
    service.products.save(productInput("U000001"));
    service.products.save(productInput("U000002"));
    expect(service.products.nextCode()).toBe("U000003");
    const code = service.barcodes.generateInternal();
    expect(code).toMatch(/^2900000\d{6}$/);
    const digits = [...code].map(Number);
    const sum = digits
      .slice(0, 12)
      .reduce(
        (total, digit, index) => total + digit * (index % 2 === 0 ? 1 : 3),
        0
      );
    expect((10 - (sum % 10)) % 10).toBe(digits[12]);
    expect(service.barcodes.generateInternal()).not.toBe(code);
  });

  it("skips a code typed by hand that holds the next number", () => {
    const { service } = openService();
    // A code saved by hand in the series' form moves the series past it…
    service.products.save(productInput("U000005"));
    expect(service.products.nextCode()).toBe("U000006");
    // …and a code the series reaches some other way (a hand-typed one in lower case) is skipped.
    const { service: other, data } = openService();
    other.products.save(productInput("x"));
    data.db.prepare("UPDATE product_product SET code_key = 'U000001'").run();
    expect(other.products.nextCode()).toBe("U000002");
  });

  it("deletes only products no hook keeps and makes the others passive", () => {
    const { service, log } = openService();
    const moved = service.products.save(productInput("M"));
    const idle = service.products.save(productInput("I"));
    log.refuse({
      type: "product.product.removing",
      when: (event) =>
        event.type === "product.product.removing" && event.productId === moved,
      message: "Hareketi ya da belgesi var; pasif yapın.",
    });
    const result = service.products.remove([moved, idle]);
    expect(result.done).toBe(1);
    expect(result.skipped).toEqual([
      {
        id: moved,
        code: "CONFLICT",
        reason: "Hareketi ya da belgesi var; pasif yapın.",
      },
    ]);
    expect(service.products.setStatus([moved], "passive")).toEqual({
      done: 1,
      skipped: [],
    });
    expect(service.products.get(moved)?.status).toBe("passive");
    expect(service.products.get(idle)).toBeNull();
    // Its barcodes, variants and search entry went with it: its codes are free again.
    expect(service.search.products("I")).toEqual([]);
    expect(service.products.save(productInput("I"))).toEqual(
      expect.any(String)
    );
    expect(log.of("product.product.removed")).toHaveLength(1);
    expect(log.of("product.product.status_changed")).toEqual([
      {
        type: "product.product.status_changed",
        productIds: [moved],
        status: "passive",
      },
    ]);
  });

  it("protects the base unit and the tracking of a product once it moved", () => {
    const { service, log } = openService();
    const productId = service.products.save(productInput("X"));
    // The stock ledger's hook: a product with movements keeps its base unit and tracking.
    log.refuse({
      type: "product.product.saving",
      when: (event) =>
        event.type === "product.product.saving" &&
        event.before !== null &&
        event.before.baseUnitId !== event.input.baseUnitId,
      message:
        "Hareketi olan ürünün ana birimi değiştirilemez; yeni ürün açın.",
      field: "baseUnitId",
    });
    log.refuse({
      type: "product.product.saving",
      when: (event) =>
        event.type === "product.product.saving" &&
        event.before !== null &&
        event.before.tracking !== event.input.tracking,
      message: "Hareketi olan ürünün izleme türü değiştirilemez.",
      field: "tracking",
    });
    const detail = service.products.get(productId);
    if (detail === null) throw new Error("missing");
    const error = refusedWith(() =>
      service.products.save({
        ...detail,
        baseUnitId: unit("kg"),
        tracking: "lot",
      })
    );
    expect(fieldsOf(error)).toEqual(["baseUnitId", "tracking"]);
    expect(service.products.get(productId)?.baseUnitId).toBe(unit("adet"));
  });

  it("saves the card as it reads it, unchanged, without a new version", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("SAME", {
        groupId: null,
        brand: "Marka",
        vatRate: pct(1000),
        weightGrams: 250,
        description: "Açıklama",
        units: [
          { unitId: unit("koli"), factor: q(120_000), isPurchaseDefault: true },
        ],
        barcode: "2990000000011",
        codes: [{ kind: "supplier", code: "TD-1" }],
      })
    );
    const first = service.products.get(id) as NonNullable<
      ReturnType<typeof service.products.get>
    >;
    expect(first).toMatchObject({
      version: 1,
      brand: "Marka",
      vatRate: 1000,
      weightGrams: 250,
      units: [
        { unitId: unit("koli"), factor: 120_000, isPurchaseDefault: true },
      ],
      barcodes: [{ code: "2990000000011", unitId: null, kind: "manufacturer" }],
      codes: [{ kind: "supplier", code: "TD-1", note: "", accountId: null }],
    });
    service.products.save(first);
    expect(service.products.get(id)).toEqual(first);
  });

  it("refuses a stale version of the card (the optimistic lock)", () => {
    const { service } = openService();
    const id = service.products.save(productInput("LOCK"));
    const detail = service.products.get(id) as ProductInput & {
      version: number;
    };
    service.products.save({ ...detail, name: "Yeni ad" });
    let error: unknown;
    try {
      service.products.save({ ...detail, name: "Eski kopya" });
    } catch (caught) {
      error = caught;
    }
    expect(isServiceError(error)).toBe(true);
    expect((error as { code: string }).code).toBe("VERSION_CONFLICT");
    // Without a version, the write goes over the current card (as 1.x's screens expect).
    const { version: _version, ...unlocked } = detail;
    void _version;
    service.products.save({ ...unlocked, name: "Kilitsiz" });
    expect(service.products.get(id)?.name).toBe("Kilitsiz");
  });
});

describe("products: variants, units and barcodes", () => {
  const sizes = (service: ReturnType<typeof openService>["service"]) => {
    const beden = service.axes.list().find((axis) => axis.name === "Beden");
    if (beden === undefined) throw new Error("no Beden");
    const [xs, s, m] = beden.values;
    return { beden, xs: xs!, s: s!, m: m! };
  };

  it("keeps a variant's id when the card changes, removes a dropped one the ledger lets go", () => {
    const { service, log } = openService();
    const { beden, s, m } = sizes(service);
    const id = service.products.save(
      productInput("TS", {
        axisIds: [beden.id],
        variants: [
          {
            id: null,
            key: "k1",
            sku: "TS-S",
            axisValues: { [beden.id]: s.id },
            salePrice: p(1_000_000),
          },
          {
            id: null,
            key: "k2",
            sku: "TS-M",
            axisValues: { [beden.id]: m.id },
          },
        ],
        barcodes: [{ code: "1111", variantKey: "k2" }],
      })
    );
    const card = service.products.get(id)!;
    expect(card.variants.map((v) => [v.sku, v.label, v.salePrice])).toEqual([
      ["TS-S", "S", 1_000_000],
      ["TS-M", "M", null],
    ]);
    const [small, medium] = card.variants;
    expect(card.barcodes).toEqual([
      expect.objectContaining({ code: "1111", variantKey: medium!.id }),
    ]);
    // M has movements: the ledger keeps it.
    log.refuse({
      type: "product.variant.removing",
      when: (event) =>
        event.type === "product.variant.removing" &&
        event.variantId === medium!.id,
      message: "TS-M seçeneğinin hareketi var; silmek yerine pasif yapın.",
    });
    const error = refusedWith(() =>
      service.products.save({ ...card, variants: [small!], barcodes: [] })
    );
    expect(error.fields).toEqual([
      {
        field: "variants",
        message: "TS-M seçeneğinin hareketi var; silmek yerine pasif yapın.",
      },
    ]);
    log.clear();
    service.products.save({ ...card, variants: [small!], barcodes: [] });
    const after = service.products.get(id)!;
    expect(after.variants.map((v) => v.id)).toEqual([small!.id]);
    expect(after.barcodes).toEqual([]);
    // Only the card's parts changed, and the card's version moved with them.
    expect(after.version).toBe(card.version + 1);
    // The dropped stock code and barcode are free for another card.
    expect(
      service.products.save(
        productInput("OTHER", {
          variants: [{ id: null, key: "default", sku: "TS-M" }],
          barcode: "1111",
        })
      )
    ).toEqual(expect.any(String));
  });

  it("swaps two stock codes in one save", () => {
    const { service } = openService();
    const { beden, s, m } = sizes(service);
    const id = service.products.save(
      productInput("SW", {
        axisIds: [beden.id],
        variants: [
          { id: null, key: "a", sku: "SW-1", axisValues: { [beden.id]: s.id } },
          { id: null, key: "b", sku: "SW-2", axisValues: { [beden.id]: m.id } },
        ],
      })
    );
    const card = service.products.get(id)!;
    const [a, b] = card.variants;
    service.products.save({
      ...card,
      variants: [
        { ...a!, sku: "SW-2" },
        { ...b!, sku: "SW-1" },
      ],
    });
    expect(
      service.products.get(id)!.variants.map((v) => [v.id, v.sku])
    ).toEqual([
      [a!.id, "SW-2"],
      [b!.id, "SW-1"],
    ]);
  });

  it("keeps a unit's id and lets the ledger keep a unit on a document", () => {
    const { service, log } = openService();
    const id = service.products.save(
      productInput("P1", {
        units: [
          { unitId: unit("koli"), factor: q(120_000), isPurchaseDefault: true },
        ],
      })
    );
    const card = service.products.get(id)!;
    const koli = card.units[0]!;
    // Koli 12 → 24 (a draft keeps its own ratio; the card's factor changes in place).
    service.products.save({
      ...card,
      units: [
        { unitId: unit("koli"), factor: q(240_000), isPurchaseDefault: true },
      ],
    });
    expect(service.products.get(id)!.units).toEqual([
      { ...koli, factor: 240_000 },
    ]);
    expect(service.convert.toBase(q(20_000), koli.id)).toBe(480_000);
    expect(service.convert.fromBase(q(480_000), koli.id)).toBe(20_000);
    expect(service.convert.toBase(q(15), null)).toBe(15);
    expect(service.convert.fromBase(q(15), null)).toBe(15);
    log.refuse({
      type: "product.product_unit.removing",
      message: "Belgelerde kullanılan bir birim kaldırılamaz.",
    });
    const latest = service.products.get(id)!;
    expect(
      fieldsOf(
        refusedWith(() => service.products.save({ ...latest, units: [] }))
      )
    ).toEqual(["units"]);
    log.clear();
    service.products.save({ ...latest, units: [] });
    expect(service.products.get(id)!.units).toEqual([]);
    expect(() =>
      service.convert.toBase(q(1), "0193a3c4-7e21-7a3b-9c4d-000000000001")
    ).toThrow(ProductError);
  });

  it("checks every part of the card and answers all its mistakes at once", () => {
    const { service } = openService();
    const { beden, s } = sizes(service);
    service.products.save(productInput("TAKEN", { barcode: "999" }));
    const error = refusedWith(() =>
      service.products.save({
        id: null,
        code: "",
        name: " ",
        baseUnitId: "0193a3c4-7e21-7a3b-9c4d-000000000009",
        groupId: "0193a3c4-7e21-7a3b-9c4d-000000000008",
        vatRate: pct(20_000),
        shelfLifeDays: -1,
        weightGrams: 1.5,
        custom: { custom_json: "[]", custom_search: "" },
        axisIds: [
          beden.id,
          beden.id,
          "0193a3c4-7e21-7a3b-9c4d-000000000007",
          "x",
          "y",
        ],
        units: [
          { unitId: "0193a3c4-7e21-7a3b-9c4d-000000000009", factor: q(0) },
          { unitId: unit("koli"), factor: q(10) },
          { unitId: unit("koli"), factor: q(10) },
          { unitId: "0193a3c4-7e21-7a3b-9c4d-000000000006", factor: q(10) },
        ],
        variants: [
          { id: null, key: "a", sku: "", purchasePrice: p(-1) },
          { id: null, key: "a", sku: "D", salePrice: p(-1) },
          {
            id: null,
            key: "b",
            sku: "d",
            axisValues: { [beden.id]: "0193a3c4-7e21-7a3b-9c4d-000000000005" },
          },
          {
            id: "0193a3c4-7e21-7a3b-9c4d-000000000004",
            key: "c",
            sku: "TAKEN",
          },
          { id: null, key: "e", sku: "E", axisValues: { [beden.id]: s.id } },
        ],
        barcodes: [
          { code: "", variantKey: "a" },
          { code: "x".repeat(65), variantKey: "zz" },
          { code: "123", variantKey: "a" },
          { code: "123", variantKey: "a" },
          { code: "999", variantKey: "a" },
          { code: "777", variantKey: "a", unitId: unit("paket") },
          { code: "778", variantKey: "a", unitId: unit("koli") },
        ],
        codes: [{ kind: "oem", code: " " }],
      })
    );
    expect(error.code).toBe("INVALID");
    expect(error.message).toBe("Ürün kodunu yazın.");
    expect(fieldsOf(error)).toEqual([
      "code",
      "name",
      "baseUnitId",
      "groupId",
      "vatRate",
      "shelfLifeDays",
      "weightGrams",
      "custom",
      "axisIds",
      "axisIds",
      "axisIds",
      "variants.a.sku",
      "variants.a.purchasePrice",
      "variants.a",
      "variants.a.salePrice",
      "variants.b.sku",
      "variants.b.axisValues",
      "variants.c",
      "variants.c.sku",
      "units",
      "units",
      "units",
      "units",
      "units",
      "barcodes",
      `barcodes.${"x".repeat(65)}`,
      `barcodes.${"x".repeat(65)}`,
      "barcodes.123",
      "barcodes.999",
      "barcodes.777",
      "codes",
    ]);
  });

  it("refuses a card without variants, with too many, and an unknown kind", () => {
    const { service } = openService();
    expect(
      fieldsOf(
        refusedWith(() =>
          service.products.save(productInput("N", { variants: [] }))
        )
      )
    ).toEqual(["variants"]);
    const many = Array.from({ length: 2001 }, (_, index) => ({
      id: null,
      key: String(index),
      sku: `N-${String(index)}`,
    }));
    expect(
      fieldsOf(
        refusedWith(() =>
          service.products.save(productInput("N", { variants: many }))
        )
      )
    ).toEqual(["variants"]);
    expect(() =>
      service.products.save({ ...productInput("N"), kind: "x" as never })
    ).toThrow(TypeError);
    expect(() => service.products.save(null as never)).toThrow(TypeError);
    expect(() =>
      service.products.save({ ...productInput("N"), variants: "x" as never })
    ).toThrow(TypeError);
    expect(() =>
      service.products.save({ ...productInput("N"), code: 1 as never })
    ).toThrow(TypeError);
    expect(() =>
      service.products.save({ ...productInput("N"), id: "nope" as never })
    ).toThrow(TypeError);
    expect(() =>
      service.products.save({
        ...productInput("N"),
        id: "0193a3c4-7e21-7a3b-9c4d-000000000004",
      })
    ).toThrow(expect.objectContaining({ code: "NOT_FOUND" }) as Error);
  });

  it("keeps an IMEI format only for a serial product, and the stored one when left out", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("TEL", { tracking: "serial", serialFormat: "imei" })
    );
    expect(service.products.get(id)!.serialFormat).toBe("imei");
    const { serialFormat: _format, ...card } = service.products.get(id)!;
    void _format;
    service.products.save(card);
    expect(service.products.get(id)!.serialFormat).toBe("imei");
    service.products.save({ ...service.products.get(id)!, tracking: "lot" });
    expect(service.products.get(id)!.serialFormat).toBe("free");
    const fresh = service.products.save(
      productInput("TEL2", { tracking: "serial" })
    );
    expect(service.products.get(fresh)!.serialFormat).toBe("free");
  });

  it("writes the custom field values it is given and keeps them when left out", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("OZ", {
        custom: { custom_json: '{"renk":"kırmızı"}', custom_search: "kirmizi" },
      })
    );
    expect(service.products.get(id)!.customJson).toBe('{"renk":"kırmızı"}');
    expect(service.search.products("kirmizi")).toEqual([id]);
    service.products.save({ ...service.products.get(id)!, name: "Başka" });
    expect(service.products.get(id)!.customJson).toBe('{"renk":"kırmızı"}');
  });
});

describe("products: events", () => {
  it("tells each save inside its transaction, and a throwing hook undoes it", () => {
    const { service, log, data } = openService();
    const id = service.products.save(productInput("EV"));
    const saved = log.of("product.product.saved");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ productId: id, isNew: true });
    const strict = createProductService(data, {
      companyRate: () => pct(2000),
      onEvent: (event) => {
        if (event.type === "product.product.saved") throw new Error("hook");
      },
    });
    expect(() => strict.products.save(productInput("EV2"))).toThrow("hook");
    expect(service.products.list().total).toBe(1);
    expect(service.search.products("EV2")).toEqual([]);
  });
});
