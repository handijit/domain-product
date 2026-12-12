import { describe, expect, it } from "vitest";

import { isProductError, SYSTEM_UNITS } from "../../lib";
import type { ProductError } from "../../lib";
import { systemUnitId } from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, q, unit } from "../support/db";

// Ported from Stok Takip Programı 1.0's tests/unit/engine/catalog.test.ts (groups),
// catalog-remove.test.ts (units and groups), axes.test.ts and unit-rename-import.test.ts (the
// units' rules).

const refusal = (work: () => unknown): ProductError => {
  try {
    work();
  } catch (error) {
    if (isProductError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

describe("units", () => {
  it("lists the shipped units first, in 1.x's order, with their usage", () => {
    const { service } = openService();
    const units = service.units.list();
    expect(units.map((u) => u.symbol)).toEqual(
      SYSTEM_UNITS.map((u) => u.symbol)
    );
    expect(units[0]).toEqual({
      id: systemUnitId("adet"),
      version: 1,
      name: "Adet",
      symbol: "adet",
      kind: "count",
      decimals: 0,
      isSystem: true,
      usage: 0,
    });
    const deste = service.units.save({
      id: null,
      name: "Deste",
      symbol: "dst",
      kind: "count",
      decimals: 0,
    });
    service.products.save(productInput("P1"));
    service.products.save(
      productInput("P2", { units: [{ unitId: deste, factor: q(100_000) }] })
    );
    const listed = service.units.list();
    expect(listed.at(-1)).toMatchObject({
      id: deste,
      isSystem: false,
      usage: 1,
    });
    expect(listed[0]?.usage).toBe(2);
  });

  it("refuses a symbol another unit holds, ignoring case and Turkish letters", () => {
    const { service } = openService();
    const error = refusal(() =>
      service.units.save({
        id: null,
        name: "Kilo",
        symbol: "KG",
        kind: "weight",
        decimals: 3,
      })
    );
    expect(error.fields).toEqual([
      {
        field: "symbol",
        message:
          "Bu kısaltma başka bir birimde kullanılıyor. Başka bir kısaltma yazın.",
      },
    ]);
    expect(
      refusal(() =>
        service.units.save({
          id: null,
          name: " ",
          symbol: "x",
          kind: "count",
          decimals: 0,
        })
      ).fields[0]?.field
    ).toBe("name");
    expect(
      refusal(() =>
        service.units.save({
          id: null,
          name: "X",
          symbol: "",
          kind: "count",
          decimals: 0,
        })
      ).fields[0]?.field
    ).toBe("symbol");
    expect(() =>
      service.units.save({
        id: null,
        name: "X",
        symbol: "x",
        kind: "nope" as never,
        decimals: 0,
      })
    ).toThrow(TypeError);
    expect(() =>
      service.units.save({
        id: null,
        name: "X",
        symbol: "x",
        kind: "count",
        decimals: 5,
      })
    ).toThrow(TypeError);
    expect(() =>
      service.units.save({
        id: null,
        name: 1 as never,
        symbol: "x",
        kind: "count",
        decimals: 0,
      })
    ).toThrow(TypeError);
  });

  it("keeps a shipped unit's symbol and kind; its name and decimals may change", () => {
    const { service } = openService();
    const adet = systemUnitId("adet");
    expect(
      refusal(() =>
        service.units.save({
          id: adet,
          name: "Adet",
          symbol: "ad",
          kind: "count",
          decimals: 0,
        })
      ).fields
    ).toEqual([
      { field: "symbol", message: "Hazır birimin kısaltması değiştirilemez." },
    ]);
    expect(
      refusal(() =>
        service.units.save({
          id: adet,
          name: "Adet",
          symbol: "adet",
          kind: "package",
          decimals: 0,
        })
      ).fields
    ).toEqual([
      { field: "kind", message: "Hazır birimin türü değiştirilemez." },
    ]);
    expect(
      service.units.save({
        id: adet,
        name: "Tane",
        symbol: "adet",
        kind: "count",
        decimals: 1,
      })
    ).toBe(adet);
    expect(service.units.list()[0]).toMatchObject({
      name: "Tane",
      decimals: 1,
      version: 2,
    });
    // A user's unit may change all of it.
    const own = service.units.save({
      id: null,
      name: "Deste",
      symbol: "dst",
      kind: "count",
      decimals: 0,
    });
    service.units.save({
      id: own,
      name: "Deste",
      symbol: "DST2",
      kind: "package",
      decimals: 2,
    });
    expect(service.units.list().at(-1)).toMatchObject({
      symbol: "DST2",
      kind: "package",
      decimals: 2,
    });
    expect(
      refusal(() =>
        service.units.save({
          id: "0193a3c4-7e21-7a3b-9c4d-000000000001",
          name: "X",
          symbol: "zz",
          kind: "count",
          decimals: 0,
        })
      ).code
    ).toBe("NOT_FOUND");
  });

  it("removes only a user's unit no card uses, with its remembered unit codes", () => {
    const { service } = openService();
    const paket = service.units.save({
      id: null,
      name: "Paket",
      symbol: "pkt",
      kind: "count",
      decimals: 0,
    });
    const free = service.units.save({
      id: null,
      name: "Deste",
      symbol: "dst",
      kind: "count",
      decimals: 0,
    });
    expect(refusal(() => service.units.remove(unit("adet"))).code).toBe(
      "CONFLICT"
    );
    service.products.save(
      productInput("P1", { units: [{ unitId: paket, factor: q(120_000) }] })
    );
    expect(refusal(() => service.units.remove(paket)).message).toBe(
      "Ürünlerde kullanılan birim silinemez."
    );
    service.unitAliases.remember("DST", free);
    service.units.remove(free);
    expect(service.units.list().some((u) => u.id === free)).toBe(false);
    expect(service.unitAliases.resolve("DST")).toBeNull();
    expect(service.unitAliases.list()).toEqual([]);
    expect(refusal(() => service.units.remove(free)).code).toBe("NOT_FOUND");
    // Its symbol is free again.
    expect(
      service.units.save({
        id: null,
        name: "Deste",
        symbol: "dst",
        kind: "count",
        decimals: 0,
      })
    ).toEqual(expect.any(String));
  });
});

describe("groups", () => {
  it("keeps the tree: paths in Turkish order, no cycle, products counted", () => {
    const { service } = openService();
    const parent = service.groups.save({
      id: null,
      parentId: null,
      name: "Kırtasiye",
      code: null,
    });
    const child = service.groups.save({
      id: null,
      parentId: parent,
      name: "Kalem",
      code: " K1 ",
    });
    service.groups.save({ id: null, parentId: null, name: "Çanta", code: "" });
    service.groups.save({ id: null, parentId: null, name: "Cetvel" });
    service.products.save(productInput("P", { groupId: child }));
    expect(
      service.groups.list().map((g) => [g.path, g.productCount, g.code])
    ).toEqual([
      ["Cetvel", 0, null],
      ["Çanta", 0, null],
      ["Kırtasiye", 0, null],
      ["Kırtasiye › Kalem", 1, "K1"],
    ]);
    // A parent at or below the group itself is refused as a field.
    for (const parentId of [child, parent]) {
      const cycle = refusal(() =>
        service.groups.save({ id: parent, parentId, name: "Kırtasiye" })
      );
      expect(cycle.code).toBe("INVALID");
      expect(cycle.fields).toEqual([
        {
          field: "parentId",
          message: "Bir grup kendi alt grubunun altına taşınamaz.",
        },
      ]);
    }
    expect(
      refusal(() =>
        service.groups.save({
          id: null,
          parentId: "0193a3c4-7e21-7a3b-9c4d-000000000001",
          name: "X",
        })
      ).fields[0]?.field
    ).toBe("parentId");
    expect(
      refusal(() => service.groups.save({ id: null, parentId: null, name: "" }))
        .fields[0]?.field
    ).toBe("name");
    expect(
      refusal(() =>
        service.groups.save({
          id: "0193a3c4-7e21-7a3b-9c4d-000000000001",
          parentId: null,
          name: "X",
        })
      ).code
    ).toBe("NOT_FOUND");
    service.groups.save({ id: child, parentId: null, name: "Kalem" });
    expect(service.groups.list().find((g) => g.id === child)?.path).toBe(
      "Kalem"
    );
  });

  it("removes a group in use: its products and sub-groups move up one level", () => {
    const { service, log } = openService();
    const top = service.groups.save({
      id: null,
      parentId: null,
      name: "Kırtasiye",
    });
    const mid = service.groups.save({ id: null, parentId: top, name: "Yazı" });
    const leaf = service.groups.save({
      id: null,
      parentId: mid,
      name: "Kalem",
    });
    const product = service.products.save(productInput("P2", { groupId: mid }));
    service.groups.remove(mid);
    expect(service.products.get(product)?.groupId).toBe(top);
    expect(service.groups.list().find((g) => g.id === leaf)?.parentId).toBe(
      top
    );
    expect(service.groups.list().map((g) => g.path)).toEqual([
      "Kırtasiye",
      "Kırtasiye › Kalem",
    ]);
    // An open count's scope keeps a group (the engine's hook).
    log.refuse({
      type: "product.group.removing",
      message:
        "Bu grup açık SP000001 (Sayım) sayımının kapsamında; sayım kapanınca ya da iptal edilince silebilirsiniz.",
    });
    expect(refusal(() => service.groups.remove(top))).toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("SP000001"),
    });
    expect(refusal(() => service.groups.remove(mid)).code).toBe("NOT_FOUND");
  });

  it("lists products of a group and every group under it", () => {
    const { service } = openService();
    const top = service.groups.save({ id: null, parentId: null, name: "A" });
    const sub = service.groups.save({ id: null, parentId: top, name: "B" });
    service.products.save(productInput("P1", { groupId: top }));
    service.products.save(productInput("P2", { groupId: sub }));
    service.products.save(productInput("P3"));
    expect(
      service.products.list({ groupId: top }).rows.map((r) => r.code)
    ).toEqual(["P1", "P2"]);
    expect(
      service.products
        .list({ groupId: sub })
        .rows.map((r) => [r.code, r.groupName])
    ).toEqual([["P2", "B"]]);
  });
});

describe("variant axes (review axis-rename-stale-variant-label)", () => {
  /** A "Desen" axis (Siyah, Beyaz) and a product with one variant of each. */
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
    const [black, white] = t.service.axes
      .list()
      .find((axis) => axis.id === axisId)!.values;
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
          {
            id: null,
            key: "k2",
            sku: "TS-BYZ",
            axisValues: { [axisId]: white!.id },
          },
        ],
      })
    );
    const labels = () =>
      t.service.variants
        .list(productId)
        .map((variant) => `${variant.sku}=${variant.label}`)
        .sort();
    const found = (query: string) =>
      t.service.products.list({ query }).rows.length;
    return {
      ...t,
      axisId,
      black: black!,
      white: white!,
      labels,
      found,
      productId,
    };
  };

  it("renames the label and the search of every variant when a value is renamed", () => {
    const { service, axisId, black, white, labels, found, log, productId } =
      world();
    expect(labels()).toEqual(["TS-BYZ=Beyaz", "TS-SYH=Siyah"]);
    service.axes.save({
      id: axisId,
      name: "Desen",
      values: [
        { id: black.id, value: "Lacivert", shortCode: "LCV" },
        { id: white.id, value: "Beyaz", shortCode: "BYZ" },
      ],
    });
    expect(labels()).toEqual(["TS-BYZ=Beyaz", "TS-SYH=Lacivert"]);
    expect(found("Lacivert")).toBe(1);
    expect(found("Siyah")).toBe(0);
    expect(log.of("product.axis.saved").at(-1)).toEqual({
      type: "product.axis.saved",
      axisId,
      productIds: [productId],
    });
  });

  it("adds a value to an axis without changing the labels it has", () => {
    const { service, axisId, black, white, labels } = world();
    service.axes.save({
      id: axisId,
      name: "Desen",
      values: [
        { id: black.id, value: "Siyah", shortCode: "SYH" },
        { id: white.id, value: "Beyaz", shortCode: "BYZ" },
        { id: null, value: "Kırmızı", shortCode: "KRM" },
      ],
    });
    expect(
      service.axes
        .list()
        .find((axis) => axis.id === axisId)!
        .values.map((v) => v.value)
    ).toEqual(["Siyah", "Beyaz", "Kırmızı"]);
    expect(labels()).toEqual(["TS-BYZ=Beyaz", "TS-SYH=Siyah"]);
  });

  it("lets two values swap their names", () => {
    const { service, axisId, black, white, labels, found } = world();
    service.axes.save({
      id: axisId,
      name: "Desen",
      values: [
        { id: white.id, value: "Siyah", shortCode: "SYH" },
        { id: black.id, value: "Beyaz", shortCode: "BYZ" },
      ],
    });
    expect(labels()).toEqual(["TS-BYZ=Siyah", "TS-SYH=Beyaz"]);
    expect(found("Siyah")).toBe(1);
  });

  it("refuses to remove a value a product uses", () => {
    const { service, axisId, white, labels } = world();
    expect(
      refusal(() =>
        service.axes.save({
          id: axisId,
          name: "Desen",
          values: [{ id: white.id, value: "Beyaz", shortCode: "BYZ" }],
        })
      )
    ).toMatchObject({
      code: "CONFLICT",
      message: "Ürünlerde kullanılan bir seçenek değeri silinemez.",
    });
    expect(
      service.axes.list().find((axis) => axis.id === axisId)!.values
    ).toHaveLength(2);
    expect(labels()).toEqual(["TS-BYZ=Beyaz", "TS-SYH=Siyah"]);
  });

  it("removes an unused value, and refuses a name or value given twice", () => {
    const { service, axisId, black, white } = world();
    const extra = service.axes.save({
      id: null,
      name: "Malzeme",
      values: [
        { id: null, value: "Pamuk" },
        { id: null, value: "Yün" },
      ],
    });
    const [cotton] = service.axes
      .list()
      .find((axis) => axis.id === extra)!.values;
    service.axes.save({
      id: extra,
      name: "Malzeme",
      values: [{ id: cotton!.id, value: "Pamuk" }],
    });
    expect(
      service.axes
        .list()
        .find((axis) => axis.id === extra)!
        .values.map((v) => [v.value, v.shortCode])
    ).toEqual([["Pamuk", ""]]);
    // "Yün" can come back after it was removed.
    service.axes.save({
      id: extra,
      name: "Malzeme",
      values: [
        { id: cotton!.id, value: "Pamuk" },
        { id: null, value: "yün" },
      ],
    });
    expect(
      refusal(() => service.axes.save({ id: null, name: "desen", values: [] }))
        .fields
    ).toEqual([
      {
        field: "name",
        message: "Bu adla bir seçenek ekseni var. Başka bir ad yazın.",
      },
    ]);
    expect(
      refusal(() =>
        service.axes.save({
          id: axisId,
          name: "Desen",
          values: [
            { id: black.id, value: "Siyah" },
            { id: white.id, value: "SİYAH" },
          ],
        })
      ).message
    ).toBe('"SİYAH" değeri iki kez yazılmış.');
    expect(
      refusal(() =>
        service.axes.save({
          id: axisId,
          name: "Desen",
          values: [{ id: null, value: " " }],
        })
      ).fields[0]?.field
    ).toBe("values.0.value");
    expect(
      refusal(() => service.axes.save({ id: null, name: "", values: [] }))
        .fields[0]?.field
    ).toBe("name");
    expect(
      refusal(() =>
        service.axes.save({
          id: "0193a3c4-7e21-7a3b-9c4d-000000000001",
          name: "Yok",
          values: [],
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        service.axes.save({
          id: axisId,
          name: "Desen",
          values: [{ id: cotton!.id, value: "Pamuk" }],
        })
      ).code
    ).toBe("NOT_FOUND");
  });

  it("ships Beden, Renk, Numara and Ölçü with Beden's and Renk's values", () => {
    const { service } = openService();
    expect(
      service.axes.list().map((axis) => [axis.name, axis.values.length])
    ).toEqual([
      ["Beden", 6],
      ["Renk", 8],
      ["Numara", 0],
      ["Ölçü", 0],
    ]);
    expect(service.axes.list()[0]?.values.map((v) => v.shortCode)).toEqual([
      "XS",
      "S",
      "M",
      "L",
      "XL",
      "2XL",
    ]);
  });
});
