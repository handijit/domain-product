import { describe, expect, it } from "vitest";

import type { ProductId, ProductInput } from "../../lib";
import { isProductError } from "../../lib";
import { productInput } from "../../lib/testing";
import { openRecord, PRODUCT } from "../support/record";
import { openService, p, q, unit } from "../support/db";

const SUPPLIER = "01a26e49-0000-7000-8000-0000000000aa" as never;

/** A card with everything that goes with it. */
const setup = () => {
  const opened = openService({ flags: ["yeni"] });
  const { service, log } = opened;
  const { products } = service;
  const group = service.groups.save({
    id: null,
    name: "Filtre",
    parentId: null,
  });
  const box = service.units.save({
    id: null,
    name: "Koli",
    symbol: "kl",
    kind: "package",
    decimals: 0,
  });
  const card = (code: string, more: Partial<ProductInput> = {}): ProductId =>
    products.save(productInput(code, more));
  const id = card("F1", {
    groupId: group,
    flags: ["yeni"],
    units: [{ unitId: box, factor: q(120_000) }],
    codes: [{ kind: "oem", code: "OEM-1" }],
    variants: [
      { id: null, key: "a", sku: "F1-A", scalePlu: 7, salePrice: p(10_000) },
      { id: null, key: "b", sku: "F1-B" },
    ],
    barcodes: [{ code: "8690000000001", variantKey: "a", unitId: null }],
  });
  // A variant taken off before the card went does not come back with it.
  const before = products.get(id) as NonNullable<
    ReturnType<typeof products.get>
  >;
  const variantId = before.variants[0]?.id as never;
  service.supplierItems.remember({
    supplierId: SUPPLIER,
    kind: "seller-code",
    code: "S-1",
    variantId,
  });
  products.save({
    ...productInput("F1"),
    ...before,
    variants: [{ ...before.variants[0], key: "a" }],
    barcodes: [{ code: "8690000000001", variantKey: "a", unitId: null }],
    codes: before.codes,
    units: before.units,
    flags: ["yeni"],
  } as unknown as ProductInput);
  const card1 = products.get(id);
  products.remove([id]);
  log.clear();
  const gone = (field: string) => {
    const [skipped] = products.restore([id]).skipped;
    expect(skipped, field).toMatchObject({ id, code: "CONFLICT" });
    return skipped?.reason;
  };
  return { ...opened, products, group, box, card, id, card1, variantId, gone };
};

describe("a removed product", () => {
  it("comes back with what went with it, and is found again", () => {
    const { products, service, id, card1, variantId, log } = setup();
    expect(products.get(id)).toBeNull();
    expect(products.restore([id])).toEqual({ done: 1, skipped: [] });
    const back = products.get(id);
    expect(back?.variants.map(({ sku }) => sku)).toEqual(["F1-A"]);
    const plain = (card: unknown): unknown =>
      JSON.parse(
        JSON.stringify(card, (key, value: unknown) =>
          key === "version" || key === "updatedAt" ? undefined : value
        )
      );
    expect(plain(back)).toEqual(plain(card1));
    expect(products.flags(id)).toEqual(["yeni"]);
    expect(products.list({ query: "8690000000001" }).total).toBe(1);
    expect(
      service.supplierItems.match(SUPPLIER, "seller-code", "S-1")?.variantId
    ).toBe(variantId);
    expect(log.of("product.product.saved")).toMatchObject([
      { productId: id, isNew: false, variantIds: [variantId] },
    ]);
    expect(log.of("product.variant.saved")).toHaveLength(1);
    // Again: it is there already.
    expect(products.restore([id])).toEqual({ done: 1, skipped: [] });
  });

  it("stays away while its code, a stock code, a PLU or a barcode is another card's", () => {
    const { products, card, gone, id } = setup();
    const take = (code: string, more: Partial<ProductInput>, why: string) => {
      const other = card(code, more);
      expect(gone(why)).toBe(why);
      products.remove([other]);
    };
    const own = (more: object) => ({
      variants: [{ id: null, key: "default", sku: "BASKA", ...more }],
    });
    take("F1", own({}), "Bu ürün kodu başka bir üründe kullanılıyor.");
    take(
      "X",
      own({ sku: "F1-A" }),
      "F1-A stok kodu başka bir üründe kullanılıyor."
    );
    take("X", own({ scalePlu: 7 }), '7 terazi kodu "Ürün X" ürününde kayıtlı.');
    take(
      "X",
      {
        barcodes: [
          { code: "8690000000001", variantKey: "default", unitId: null },
        ],
      },
      '8690000000001 barkodu artık "Ürün X" ürününde kayıtlı.'
    );
    expect(products.restore([id]).done).toBe(1);
  });

  it("leaves a group, a unit and a supplier's code that are gone or another's", () => {
    const { service, products, group, box, card, id } = setup();
    service.groups.remove(group);
    service.units.remove(box);
    const other = card("X");
    service.supplierItems.remember({
      supplierId: SUPPLIER,
      kind: "seller-code",
      code: "S-1",
      variantId: products.get(other)?.variants[0]?.id as never,
    });
    expect(products.restore([id]).done).toBe(1);
    expect(products.get(id)).toMatchObject({ groupId: null, units: [] });
    expect(
      service.supplierItems.match(SUPPLIER, "seller-code", "S-1")?.variantId
    ).toBe(products.get(other)?.variants[0]?.id);
  });

  it("needs its base unit, and cannot be one an older version removed", () => {
    const { service, products, db, gone, id } = setup();
    const kg = service.units.save({
      id: null,
      name: "Çuval",
      symbol: "çvl",
      kind: "package",
      decimals: 0,
    });
    db.prepare("UPDATE product_product SET base_unit_id = ? WHERE id = ?").run(
      kg,
      id
    );
    service.units.remove(kg);
    expect(gone("unit")).toBe("Ana birim seçin.");
    db.prepare("UPDATE product_product SET base_unit_id = ? WHERE id = ?").run(
      unit("adet"),
      id
    );
    // It took a card's parts before the card itself.
    db.prepare(
      "UPDATE product_product SET deleted_at = '2027-01-01T00:00:00.000Z' WHERE id = ?"
    ).run(id);
    expect(gone("old")).toMatch(/eski bir sürümünde silinmiş/);
    expect(products.restore([SUPPLIER]).skipped).toMatchObject([
      { code: "NOT_FOUND" },
    ]);
  });
});

describe("the record's restore", () => {
  it("brings the card and the engine's own row back, under the version it was removed at", () => {
    const restored: string[] = [];
    const { save, call, refused, db } = openRecord(PRODUCT, {
      extra: { restore: (id) => restored.push(id) },
    });
    const { id, version } = save({ name: "Filtre", code: "F1" });
    expect(call("remove", { id, version })).toMatchObject({ ok: true });
    const { version: at } = db
      .prepare("SELECT version FROM product_product WHERE id = ?")
      .get(id) as { version: number };
    expect(refused("restore", { id, version: at + 1 })).toMatchObject({
      code: "CONFLICT",
      reason: "versionConflict",
    });
    expect(call("restore", { id, version: at })).toMatchObject({
      ok: true,
      row: { id, name: "Filtre" },
    });
    expect(restored).toEqual([id]);
    expect(refused("restore", { id: SUPPLIER, version: 1 })).toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("needs nothing of the engine", () => {
    const { save, call } = openRecord(PRODUCT);
    const { id, version } = save({ name: "Filtre", code: "F1" });
    call("remove", { id, version });
    expect(call("restore", { id, version: version + 1 })).toMatchObject({
      ok: true,
    });
  });
});

describe("a removed price list", () => {
  it("comes back with the lines that went with it, while its name is free", () => {
    const { service } = openService();
    const { priceLists, products } = service;
    const [one, two] = ["A", "B"].map((code) =>
      products.save(productInput(code))
    ) as [ProductId, ProductId];
    const list = priceLists.save({ id: null, name: "Bayi", currency: "TRY" });
    const line = (productId: ProductId) =>
      priceLists.saveLine({
        id: null,
        priceListId: list,
        productId,
        price: p(10_000),
      });
    priceLists.removeLine(line(one));
    line(two);
    priceLists.remove(list);
    const other = priceLists.save({ id: null, name: "bayi", currency: "TRY" });
    const refusal = (work: () => void): unknown => {
      try {
        work();
      } catch (error) {
        if (isProductError(error)) return error.code;
        throw error;
      }
      return null;
    };
    expect(refusal(() => priceLists.restore(list))).toBe("CONFLICT");
    priceLists.remove(other);
    priceLists.restore(list);
    priceLists.restore(list);
    expect(priceLists.get(list)).toMatchObject({ name: "Bayi", lineCount: 1 });
    expect(priceLists.lines(list).map(({ productId }) => productId)).toEqual([
      two,
    ]);
    expect(refusal(() => priceLists.restore(one as never))).toBe("NOT_FOUND");
  });
});
