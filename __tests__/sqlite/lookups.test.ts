import { describe, expect, it } from "vitest";

import { isProductError } from "../../lib";
import type { ProductError } from "../../lib";
import { productInput } from "../../lib/testing";
import { openService, p, pct, q, unit } from "../support/db";

// Ported from Stok Takip Programı 1.0's tests/unit/engine/barcode-link.test.ts (motor §15 S1's
// last clause and the default purchase and sale units), with the e-İrsaliye matching memory
// (ebelge.service.ts's ebelge_alias and ebelge_unit_alias) now the card's.

const refusal = (work: () => unknown): ProductError => {
  try {
    work();
  } catch (error) {
    if (isProductError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

const cartonProduct = (service: ReturnType<typeof openService>["service"]) => {
  const productId = service.products.save(
    productInput("S1-LINK", {
      units: [
        { unitId: unit("koli"), factor: q(120_000), isPurchaseDefault: true },
      ],
    })
  );
  const variantId = service.products.get(productId)!.variants[0]!.id;
  return { productId, variantId };
};

describe("an unknown barcode linked to a product", () => {
  it("finds the product on the second scan, in the unit the code was linked to", () => {
    const { service, log } = openService();
    const { productId, variantId } = cartonProduct(service);
    const code = "2990000000059";
    expect(service.barcodes.lookup(code)).toEqual({ found: false, code });
    expect(
      service.barcodes.link({ code, variantId, unitId: unit("koli") })
    ).toBe(variantId);
    expect(service.barcodes.lookup(code)).toMatchObject({
      found: true,
      matchedBy: "barcode",
      variantId,
      unitSymbol: "koli",
      factor: 120_000,
    });
    // The product card lists it, and search finds it.
    expect(
      service.products.get(productId)?.barcodes.map((b) => b.code)
    ).toContain(code);
    expect(service.search.products(code)).toEqual([productId]);
    expect(log.of("product.barcode.linked")).toEqual([
      { type: "product.barcode.linked", productId, variantId, code },
    ]);
  });

  it("refuses a code that already names a product, a unit the product lacks, a missing product", () => {
    const { service } = openService();
    const { variantId } = cartonProduct(service);
    service.products.save(productInput("OTHER", { barcode: "2990000000066" }));
    expect(
      refusal(() =>
        service.barcodes.link({
          code: "2990000000066",
          variantId,
          unitId: null,
        })
      )
    ).toMatchObject({
      code: "CONFLICT",
      message: "2990000000066 zaten “Ürün OTHER” ürününün barkodu.",
    });
    // A stock code is a code too: linking it as a barcode would shadow the other product.
    expect(
      refusal(() =>
        service.barcodes.link({ code: "other", variantId, unitId: null })
      )
    ).toMatchObject({
      code: "CONFLICT",
      message: "other zaten “Ürün OTHER” ürününün kodu.",
    });
    expect(
      refusal(() =>
        service.barcodes.link({
          code: "2990000000073",
          variantId,
          unitId: unit("paket"),
        })
      ).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.barcodes.link({
          code: "2990000000080",
          variantId: "0193a3c4-7e21-7a3b-9c4d-000000000001",
          unitId: null,
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        service.barcodes.link({ code: " ", variantId, unitId: null })
      ).fields[0]?.field
    ).toBe("code");
    expect(
      refusal(() =>
        service.barcodes.link({ code: "9".repeat(65), variantId, unitId: null })
      ).fields[0]?.field
    ).toBe("code");
    expect(() =>
      service.barcodes.link({ code: 1 as never, variantId, unitId: null })
    ).toThrow(TypeError);
    expect(() =>
      service.barcodes.link({
        code: "1",
        variantId,
        unitId: null,
        kind: "x" as never,
      })
    ).toThrow(TypeError);
    // The base unit is the same as no unit.
    expect(
      service.barcodes.link({
        code: "2990000000097",
        variantId,
        unitId: unit("adet"),
        kind: "internal",
      })
    ).toBe(variantId);
    expect(service.barcodes.lookup("2990000000097")).toMatchObject({
      productUnitId: null,
      unitSymbol: "adet",
      factor: 10_000,
    });
  });

  it("takes a barcode off its variant", () => {
    const { service } = openService();
    const { productId, variantId } = cartonProduct(service);
    service.barcodes.link({ code: "ABC-1", variantId, unitId: null });
    expect(service.barcodes.unlink("abc-1")).toBe(true);
    expect(service.barcodes.unlink("abc-1")).toBe(false);
    expect(service.products.get(productId)?.barcodes).toEqual([]);
    expect(service.barcodes.lookup("ABC-1").found).toBe(false);
  });
});

describe("the default purchase and sale units of a product", () => {
  it("gives a typed or picked code the default unit of the line, never overriding a barcode", () => {
    const { service } = openService();
    const productId = service.products.save(
      productInput("UNITS", {
        units: [
          { unitId: unit("koli"), factor: q(120_000), isPurchaseDefault: true },
          { unitId: unit("paket"), factor: q(60_000), isSaleDefault: true },
        ],
        barcode: "2990000000097",
        vatRate: pct(1000),
        variants: [
          {
            id: null,
            key: "default",
            sku: "UNITS",
            purchasePrice: p(50_000),
            salePrice: p(80_000),
          },
        ],
      })
    );
    expect(service.barcodes.lookup("UNITS", "purchase")).toMatchObject({
      productId,
      matchedBy: "sku",
      unitSymbol: "koli",
      factor: 120_000,
      purchasePrice: 50_000,
      salePrice: 80_000,
      vatRate: 1000,
    });
    expect(service.barcodes.lookup("units", "sale")).toMatchObject({
      unitSymbol: "paket",
      factor: 60_000,
    });
    // No purpose (a transfer, a count): the base unit, as before.
    expect(service.barcodes.lookup("UNITS")).toMatchObject({
      productUnitId: null,
      unitSymbol: "adet",
      factor: 10_000,
    });
    // The base-unit barcode states its unit: a scan is one piece even on a purchase.
    expect(
      service.barcodes.lookup(" 2990000000097 ", "purchase")
    ).toMatchObject({
      productUnitId: null,
      unitSymbol: "adet",
      factor: 10_000,
    });
    // A product code names the product's first variant.
    const second = service.products.save(
      productInput("PC", {
        variants: [
          { id: null, key: "a", sku: "PC-A" },
          { id: null, key: "b", sku: "PC-B" },
        ],
      })
    );
    expect(service.barcodes.lookup("pc", "sale")).toMatchObject({
      matchedBy: "code",
      productId: second,
      sku: "PC-A",
      unitSymbol: "adet",
    });
    expect(service.barcodes.lookup("")).toEqual({ found: false, code: "" });
    expect(() => service.barcodes.lookup(1 as never)).toThrow(TypeError);
  });
});

describe("product codes, supplier items and unit codes", () => {
  it("finds a product by an OEM or supplier code, narrowed by kind and supplier", () => {
    const { service } = openService();
    const supplier = "0193a3c4-7e21-7a3b-9c4d-0000000000aa";
    const other = "0193a3c4-7e21-7a3b-9c4d-0000000000bb";
    const id = service.products.save(
      productInput("P", {
        codes: [
          { kind: "supplier", code: "td-9", accountId: supplier },
          { kind: "oem", code: "OEM-1", note: "Bosch" },
        ],
      })
    );
    const variantId = service.products.get(id)!.variants[0]!.id;
    expect(service.codes.find("TD-9")).toEqual([
      { productId: id, variantId, kind: "supplier" },
    ]);
    expect(
      service.codes.find("TD-9", { kind: "supplier", accountId: supplier })
    ).toHaveLength(1);
    expect(
      service.codes.find("TD-9", { kind: "supplier", accountId: other })
    ).toEqual([]);
    expect(
      service.codes.find("OEM-1", { kind: "oem", accountId: other })
    ).toHaveLength(1);
    expect(service.codes.find("OEM-1", { kind: "supplier" })).toEqual([]);
    expect(service.products.get(id)!.codes).toEqual([
      { kind: "supplier", code: "td-9", note: "", accountId: supplier },
      { kind: "oem", code: "OEM-1", note: "Bosch", accountId: null },
    ]);
    // A code changed in place keeps its row; a removed one goes.
    const card = service.products.get(id)!;
    service.products.save({
      ...card,
      codes: [{ kind: "oem", code: "oem-1", note: "Bosch GmbH" }],
    });
    expect(service.products.get(id)!.codes).toEqual([
      { kind: "oem", code: "oem-1", note: "Bosch GmbH", accountId: null },
    ]);
    expect(service.codes.find("TD-9")).toEqual([]);
  });

  it("remembers what a supplier calls an item, per supplier and for every supplier", () => {
    const { service } = openService();
    const supplier = "0193a3c4-7e21-7a3b-9c4d-0000000000aa";
    const id = service.products.save(
      productInput("P", {
        units: [{ unitId: unit("koli"), factor: q(120_000) }],
      })
    );
    const card = service.products.get(id)!;
    const variantId = card.variants[0]!.id;
    const koli = card.units[0]!.id;
    expect(
      service.supplierItems.match(supplier, "seller-code", "ABC-1")
    ).toBeNull();
    service.supplierItems.remember({
      supplierId: supplier,
      kind: "seller-code",
      code: "ABC-1",
      variantId,
      productUnitId: koli,
    });
    service.supplierItems.remember({
      supplierId: null,
      kind: "name",
      code: "su sise",
      variantId,
    });
    expect(
      service.supplierItems.match(supplier, "seller-code", "abc-1")
    ).toEqual({
      variantId,
      productUnitId: koli,
      kind: "seller-code",
      isOwn: true,
    });
    expect(
      service.supplierItems.match(null, "seller-code", "ABC-1")
    ).toBeNull();
    expect(service.supplierItems.match(null, "name", "SU SISE")).toEqual({
      variantId,
      productUnitId: null,
      kind: "name",
      isOwn: false,
    });
    expect(service.supplierItems.match(null, "name", " ")).toBeNull();
    // A new answer replaces the old one.
    const second = service.products.save(productInput("Q"));
    const secondVariant = service.products.get(second)!.variants[0]!.id;
    service.supplierItems.remember({
      supplierId: supplier,
      kind: "seller-code",
      code: "abc-1",
      variantId: secondVariant,
    });
    expect(
      service.supplierItems.match(supplier, "seller-code", "ABC-1")?.variantId
    ).toBe(secondVariant);
    expect(
      refusal(() =>
        service.supplierItems.remember({
          supplierId: null,
          kind: "name",
          code: " ",
          variantId,
        })
      ).fields[0]?.field
    ).toBe("code");
    expect(
      refusal(() =>
        service.supplierItems.remember({
          supplierId: null,
          kind: "name",
          code: "x",
          variantId: "0193a3c4-7e21-7a3b-9c4d-000000000001",
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        service.supplierItems.remember({
          supplierId: null,
          kind: "name",
          code: "x",
          variantId: secondVariant,
          productUnitId: koli,
        })
      ).fields[0]?.field
    ).toBe("productUnitId");
    expect(() => service.supplierItems.match(null, "x" as never, "a")).toThrow(
      TypeError
    );
    // A dropped unit is taken off the answers that named it; a dropped variant takes its answers.
    service.products.save({ ...service.products.get(id)!, units: [] });
    expect(
      service.supplierItems.match(null, "name", "su sise")?.productUnitId
    ).toBeNull();
    service.products.remove([id]);
    expect(service.supplierItems.match(null, "name", "su sise")).toBeNull();
  });

  it("remembers which unit a unit code outside GİB's list is", () => {
    const { service } = openService();
    expect(service.unitAliases.resolve("NIU")).toBeNull();
    service.unitAliases.remember(" niu ", unit("adet"));
    expect(service.unitAliases.resolve("NIU")).toBe(unit("adet"));
    service.unitAliases.remember("NIU", unit("koli"));
    service.unitAliases.remember("BX", unit("kutu"));
    expect(service.unitAliases.list()).toEqual([
      { unitCode: "BX", unitId: unit("kutu") },
      { unitCode: "NIU", unitId: unit("koli") },
    ]);
    expect(
      refusal(() => service.unitAliases.remember("", unit("adet"))).fields[0]
        ?.field
    ).toBe("unitCode");
    expect(
      refusal(() =>
        service.unitAliases.remember(
          "X",
          "0193a3c4-7e21-7a3b-9c4d-000000000001"
        )
      ).code
    ).toBe("NOT_FOUND");
  });
});

describe("variants for documents", () => {
  it("gives a variant with its product's line fields", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("V", { tracking: "lot", expiryKind: "use_by" })
    );
    const variantId = service.products.get(id)!.variants[0]!.id;
    expect(service.variants.get(variantId)).toMatchObject({
      id: variantId,
      productId: id,
      sku: "V",
      product: {
        code: "V",
        name: "Ürün V",
        tracking: "lot",
        expiryKind: "use_by",
        vat: {
          sale: {
            rate: 2000,
            source: "company",
            groupName: null,
            exemptionCode: null,
          },
          purchase: {
            rate: 2000,
            source: "company",
            groupName: null,
            exemptionCode: null,
          },
        },
        status: "active",
        baseUnitId: unit("adet"),
      },
    });
    expect(
      service.variants.get("0193a3c4-7e21-7a3b-9c4d-000000000001")
    ).toBeNull();
  });

  it("picks active variants of active stock products, best match first", () => {
    const { service } = openService();
    service.products.save(
      productInput("ZZ-1", { name: "Zımba", barcode: "111" })
    );
    service.products.save(productInput("AA-1", { name: "Ataş" }));
    service.products.save(
      productInput("SRV", { name: "Montaj", kind: "service" })
    );
    service.products.save(
      productInput("PAS", { name: "Pasif ürün", status: "passive" })
    );
    service.products.save(
      productInput("TWO", {
        name: "Çift",
        variants: [
          { id: null, key: "a", sku: "TWO-A" },
          { id: null, key: "b", sku: "TWO-B", status: "passive" },
        ],
      })
    );
    expect(service.variants.pick("").map((row) => row.sku)).toEqual([
      "AA-1",
      "TWO-A",
      "ZZ-1",
    ]);
    expect(service.variants.pick("111")).toEqual([
      expect.objectContaining({
        sku: "ZZ-1",
        barcode: "111",
        unitSymbol: "adet",
        decimals: 0,
        variantLabel: "",
      }),
    ]);
    expect(service.variants.pick("yok")).toEqual([]);
    expect(service.variants.pick("a", 1)).toHaveLength(1);
    expect(() => service.variants.pick("", 0)).toThrow(TypeError);
  });
});
