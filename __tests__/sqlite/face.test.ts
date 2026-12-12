import { describe, expect, it } from "vitest";

import { isProductError } from "../../lib";
import type { ProductError } from "../../lib";
import { productInput } from "../../lib/testing";
import { openService, p, q, unit } from "../support/db";

// The parts of stock extraction §5.1's service face beyond 1.0's own (one axis value, one
// product code, the variant event), the card's has_variants flag, and a variant replaced by a
// new one with its stock code in one save (1.0 failed there with SQLite's raw UNIQUE error).

const refusal = (work: () => unknown): ProductError => {
  try {
    work();
  } catch (error) {
    if (isProductError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

const MISSING = "0193a3c4-7e21-7a3b-9c4d-000000000001";

describe("axes.saveValue", () => {
  const world = () => {
    const t = openService();
    const axisId = t.service.axes.save({
      id: null,
      name: "Desen",
      values: [
        { id: null, value: "Siyah", shortCode: "SYH" },
        { id: null, value: "Beyaz", shortCode: "BYZ" },
      ],
    });
    const values = () =>
      t.service.axes.list().find((axis) => axis.id === axisId)!.values;
    const [black] = values();
    const productId = t.service.products.save(
      productInput("TS", {
        axisIds: [axisId],
        variants: [
          {
            id: null,
            key: "k1",
            sku: "TS-SYH",
            axisValues: { [axisId]: black!.id },
          },
        ],
      })
    );
    return { ...t, axisId, values, black: black!, productId };
  };

  it("adds a value at the end and renames one, relabelling its variants", () => {
    const { service, axisId, values, black, productId, log } = world();
    const added = service.axes.saveValue(axisId, {
      id: null,
      value: " Gri ",
      shortCode: "GRİ",
    });
    expect(values().map((v) => [v.id === added, v.value, v.shortCode])).toEqual(
      [
        [false, "Siyah", "SYH"],
        [false, "Beyaz", "BYZ"],
        [true, "Gri", "GRİ"],
      ]
    );
    log.clear();
    // The short code stays when it is left out.
    expect(
      service.axes.saveValue(axisId, { id: black.id, value: "Antrasit" })
    ).toBe(black.id);
    expect(values()[0]).toMatchObject({ value: "Antrasit", shortCode: "SYH" });
    const variantId = service.variants.list(productId)[0]!.id;
    expect(service.variants.list(productId)[0]!.label).toBe("Antrasit");
    expect(log.events.map((event) => event.type)).toEqual([
      "product.variant.saved",
      "product.axis.saved",
    ]);
    expect(log.of("product.variant.saved")).toEqual([
      { type: "product.variant.saved", productId, variantId, isNew: false },
    ]);
  });

  it("names its own fields, and refuses a missing axis, value or a stale version", () => {
    const { service, axisId, values, black } = world();
    const twice = refusal(() =>
      service.axes.saveValue(axisId, { id: null, value: "beyaz" })
    );
    expect(twice.code).toBe("INVALID");
    expect(twice.fields.map((issue) => issue.field)).toEqual(["value"]);
    expect(
      refusal(() => service.axes.saveValue(axisId, { id: black.id, value: "" }))
        .fields[0]?.field
    ).toBe("value");
    expect(
      refusal(() => service.axes.saveValue(MISSING, { id: null, value: "X" }))
        .code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() => service.axes.saveValue(axisId, { id: MISSING, value: "X" }))
        .code
    ).toBe("NOT_FOUND");
    const { version } = values()[0]!;
    service.axes.saveValue(axisId, { id: black.id, version, value: "Kömür" });
    expect(() =>
      service.axes.saveValue(axisId, { id: black.id, version, value: "Is" })
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    // A refusal of the axis itself (a value a variant uses) keeps its own field.
    expect(values()[0]?.value).toBe("Kömür");
    expect(() =>
      service.axes.saveValue(axisId, { id: black.id, value: 7 as never })
    ).toThrow(TypeError);
  });

  it("keeps a field outside the value as the axis named it", () => {
    const { service, axisId, db } = world();
    // Another node's merge left two live values with one key: the axis's own check names the
    // value it finds twice, which is not the one being saved.
    db.prepare("DROP INDEX product_axis_value_key_idx").run();
    db.prepare(
      "UPDATE product_axis_value SET value = 'Beyaz', value_key = 'beyaz' WHERE value = 'Siyah'"
    ).run();
    const error = refusal(() =>
      service.axes.saveValue(axisId, { id: null, value: "Mor" })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "values.1.value",
    ]);
  });
});

describe("codes: one product code at a time", () => {
  it("adds, lists, changes and removes a code, and the index follows", () => {
    const { service } = openService();
    const supplier = "0193a3c4-7e21-7a3b-9c4d-0000000000aa";
    const productId = service.products.save(
      productInput("P", { codes: [{ kind: "oem", code: "OEM-1" }] })
    );
    const added = service.codes.save({
      id: null,
      productId,
      kind: "supplier",
      code: " td-9 ",
      note: " katalog ",
      accountId: supplier,
    });
    expect(service.codes.list(productId)).toEqual([
      expect.objectContaining({ kind: "oem", code: "OEM-1", note: "" }),
      {
        id: added,
        version: 1,
        productId,
        kind: "supplier",
        code: "td-9",
        note: "katalog",
        accountId: supplier,
      },
    ]);
    // The card reads the same codes, and saving it keeps the one added on its own.
    expect(service.products.get(productId)!.codes.map((c) => c.code)).toEqual([
      "OEM-1",
      "td-9",
    ]);
    expect(service.search.products("td-9")).toEqual([productId]);
    expect(service.codes.find("TD-9")).toHaveLength(1);

    service.codes.save({
      id: added,
      version: 1,
      productId,
      kind: "equivalent",
      code: "ESD-4",
    });
    expect(service.codes.list(productId)[1]).toMatchObject({
      id: added,
      version: 2,
      kind: "equivalent",
      code: "ESD-4",
      note: "",
      accountId: null,
    });
    expect(service.search.products("td-9")).toEqual([]);
    expect(service.search.products("esd-4")).toEqual([productId]);
    expect(() =>
      service.codes.save({
        id: added,
        version: 1,
        productId,
        kind: "oem",
        code: "X",
      })
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));

    service.codes.remove(added);
    expect(service.codes.list(productId).map((c) => c.code)).toEqual(["OEM-1"]);
    expect(service.search.products("esd-4")).toEqual([]);
    expect(refusal(() => service.codes.remove(added)).code).toBe("NOT_FOUND");
    service.products.remove([productId]);
    expect(service.codes.list(productId)).toEqual([]);
  });

  it("refuses an empty code, a missing card or code, and an unknown kind", () => {
    const { service } = openService();
    const productId = service.products.save(productInput("P"));
    const otherId = service.products.save(productInput("R"));
    expect(
      refusal(() =>
        service.codes.save({ id: null, productId, kind: "oem", code: "  " })
      ).fields
    ).toEqual([{ field: "code", message: "Kodu yazın." }]);
    expect(
      refusal(() =>
        service.codes.save({
          id: null,
          productId: MISSING,
          kind: "oem",
          code: "A",
        })
      ).code
    ).toBe("NOT_FOUND");
    const codeId = service.codes.save({
      id: null,
      productId,
      kind: "oem",
      code: "A",
    });
    // A code is changed only through its own card.
    expect(
      refusal(() =>
        service.codes.save({
          id: codeId,
          productId: otherId,
          kind: "oem",
          code: "B",
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        service.codes.save({ id: MISSING, productId, kind: "oem", code: "B" })
      ).code
    ).toBe("NOT_FOUND");
    expect(() =>
      service.codes.save({
        id: null,
        productId,
        kind: "isbn" as never,
        code: "A",
      })
    ).toThrow(TypeError);
    expect(() =>
      service.codes.save({ id: null, productId, kind: "oem", code: 5 as never })
    ).toThrow(TypeError);
    expect(() =>
      service.codes.save({
        id: null,
        productId,
        kind: "oem",
        code: "A",
        note: 5 as never,
      })
    ).toThrow(TypeError);
  });
});

describe("the variant event and the has_variants flag", () => {
  const flag = (db: ReturnType<typeof openService>["db"], id: string) =>
    (
      db
        .prepare("SELECT has_variants FROM product_product WHERE id = ?")
        .get(id) as { has_variants: number }
    ).has_variants;

  it("tells each added or changed variant before the card's own event", () => {
    const { service, log } = openService();
    const id = service.products.save(
      productInput("TS", {
        variants: [
          { id: null, key: "a", sku: "TS-A" },
          { id: null, key: "b", sku: "TS-B" },
        ],
      })
    );
    const [a, b] = service.products.get(id)!.variants;
    expect(log.events.map((event) => event.type)).toEqual([
      "product.product.saving",
      "product.variant.saved",
      "product.variant.saved",
      "product.product.saved",
    ]);
    expect(log.of("product.variant.saved")).toEqual([
      {
        type: "product.variant.saved",
        productId: id,
        variantId: a!.id,
        isNew: true,
      },
      {
        type: "product.variant.saved",
        productId: id,
        variantId: b!.id,
        isNew: true,
      },
    ]);
    log.clear();
    const card = service.products.get(id)!;
    service.products.save(card);
    expect(log.of("product.variant.saved")).toEqual([]);
    service.products.save({
      ...card,
      variants: card.variants.map((variant) =>
        variant.id === b!.id ? { ...variant, salePrice: p(990_000) } : variant
      ),
    });
    expect(log.of("product.variant.saved")).toEqual([
      {
        type: "product.variant.saved",
        productId: id,
        variantId: b!.id,
        isNew: false,
      },
    ]);
  });

  it("marks a card with more than one variant, or with an axis, as having variants", () => {
    const { service, db } = openService();
    const beden = service.axes.list().find((axis) => axis.name === "Beden")!;
    const single = service.products.save(productInput("S1"));
    expect(flag(db, single)).toBe(0);
    const two = service.products.save(
      productInput("S2", {
        variants: [
          { id: null, key: "a", sku: "S2-A" },
          { id: null, key: "b", sku: "S2-B" },
        ],
      })
    );
    expect(flag(db, two)).toBe(1);
    const axisOnly = service.products.save(
      productInput("S3", {
        axisIds: [beden.id],
        variants: [
          {
            id: null,
            key: "a",
            sku: "S3-M",
            axisValues: { [beden.id]: beden.values[2]!.id },
          },
        ],
      })
    );
    expect(flag(db, axisOnly)).toBe(1);
    // Back to one variant without an axis: the flag follows the card.
    const card = service.products.get(two)!;
    service.products.save({ ...card, variants: [card.variants[0]!] });
    expect(flag(db, two)).toBe(0);
  });
});

describe("a variant replaced by a new one with its stock code", () => {
  it("drops the old variant first, so the new one takes the stock code and its barcode", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("P", {
        units: [{ unitId: unit("koli"), factor: q(120_000) }],
        barcodes: [
          { code: "8690000000011", variantKey: "default", unitId: null },
        ],
      })
    );
    const card = service.products.get(id)!;
    const old = card.variants[0]!;
    service.products.save({
      ...card,
      variants: [{ id: null, key: "new", sku: "p", status: "active" }],
      barcodes: [{ code: "8690000000011", variantKey: "new", unitId: null }],
    });
    const after = service.products.get(id)!;
    expect(after.variants).toHaveLength(1);
    expect(after.variants[0]!.id).not.toBe(old.id);
    expect(after.variants[0]!.sku).toBe("p");
    expect(after.barcodes).toEqual([
      expect.objectContaining({
        code: "8690000000011",
        variantKey: after.variants[0]!.id,
      }),
    ]);
    expect(service.variants.get(old.id)).toBeNull();
    expect(service.barcodes.lookup("8690000000011")).toMatchObject({
      variantId: after.variants[0]!.id,
    });
  });

  it("still refuses a stock code another card holds, as a field", () => {
    const { service } = openService();
    service.products.save(productInput("TAKEN"));
    const id = service.products.save(productInput("P"));
    const card = service.products.get(id)!;
    const error = refusal(() =>
      service.products.save({
        ...card,
        variants: [{ id: null, key: "new", sku: "taken", status: "active" }],
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "variants.new.sku",
    ]);
  });
});
