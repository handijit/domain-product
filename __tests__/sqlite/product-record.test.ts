import { uniqueKey } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";
import type { RecordDefinition, RecordService } from "@handijitcom/engine-kit";
import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { PRODUCT_SORT_FIELDS, replaceFirstCode } from "../../lib/index";
import { productRecord } from "../../lib/sqlite";
import type { ProductRecord, ProductRecordExtra } from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, p, q, unit } from "../support/db";
import { openRecord, PRODUCT, SERVICE } from "../support/record";
import type { Row } from "../support/record";

/** The OEM no as the service engine keeps it: the card's first code of the kind. */
const OEM: ProductRecordExtra = {
  read: (card) => ({
    oem_code: card.codes.find((code) => code.kind === "oem")?.code ?? null,
  }),
  input: (draft, { value }) => ({
    ...draft,
    codes: replaceFirstCode(
      draft.codes ?? [],
      "oem",
      (value("oem_code") ?? "") as string
    ),
  }),
};

const names = ({ rows }: { rows: Row[] }): unknown[] =>
  rows.map((row) => row.name);

describe("the product record over engine-kit's serviceRecordOps", () => {
  it("is a RecordService", () => {
    expectTypeOf<ProductRecord>().toExtend<RecordService>();
    const { data, service } = openService();
    expect(Object.isFrozen(productRecord(data, service))).toBe(true);
    expect(() => productRecord(data, service, { kinds: [] })).toThrow(
      "productRecord: kinds must name a kind"
    );
  });

  // The service engine's own test (engine-service-and-work-order, catalog.test.ts).
  it("keeps a card with one variant, its prices and VAT, and writes it back whole", () => {
    const { save, list, refused, call } = openRecord(PRODUCT);
    const pad = save({
      code: "FB-01",
      name: "Fren balatası",
      kind: "stock",
      unit: "takım",
      sale_price: 1_500_000,
      purchase_price: 900_000,
      vat_rate: 2000,
      brand: "Bosch",
    });
    expect(pad).toMatchObject({
      unit: "takım",
      sale_price: 1_500_000,
      price_includes_vat: false,
      brand: "Bosch",
      active: true,
      variant_count: 1,
    });
    const oil = save({ code: "YG-01", name: "Motor yağı", kind: "consumable" });
    expect(oil).toMatchObject({
      unit: "adet",
      sale_price: null,
      vat_rate: null,
      vat: { sale: { rate: 2000, source: "company" } },
      brand: null,
      barcode: null,
      description: null,
    });
    save({ code: "SRV", name: "Arıza tespiti", kind: "service" });
    const changed = save({
      id: pad.id,
      version: pad.version,
      sale_price: 1_650_000,
    });
    expect(changed).toMatchObject({
      sale_price: 1_650_000,
      purchase_price: 900_000,
      unit: "takım",
    });
    expect(list({ search: "fren" }).rows).toMatchObject([{ id: pad.id }]);
    expect(list({ filters: { kind: ["service"] } }).total).toBe(1);
    // The engine's copy answered every card to two kinds.
    expect(names(list({ filters: { kind: ["service", "stock"] } }))).toEqual([
      "Arıza tespiti",
      "Fren balatası",
    ]);
    expect(refused("remove", { id: oil.id, version: 9 })).toMatchObject({
      code: "CONFLICT",
      reason: "versionConflict",
    });
    expect(call("remove", { id: oil.id, version: oil.version })).toMatchObject({
      ok: true,
    });
    expect(refused("get", oil.id).code).toBe("NOT_FOUND");
    expect(list().total).toBe(2);
  });

  it("writes back a card with several variants, units, barcodes and codes as it was", () => {
    const { save, service, call } = openRecord(PRODUCT, { extra: OEM });
    const id = service.products.save({
      id: null,
      code: "LS-1",
      name: "Lastik",
      baseUnitId: unit("adet"),
      variants: [
        { id: null, key: "yaz", sku: "LS-1-Y", salePrice: p(10_000) },
        {
          id: null,
          key: "kis",
          sku: "LS-1-K",
          salePrice: p(12_000),
          status: "passive",
        },
      ],
      units: [{ unitId: unit("koli"), factor: q(40_000) }],
      barcodes: [
        { code: "8690000000012", variantKey: "kis" },
        { code: "8690000000029", variantKey: "yaz", unitId: unit("koli") },
      ],
      codes: [
        { kind: "oem", code: "OEM-1" },
        { kind: "oem", code: "OEM-2" },
        { kind: "old", code: "ESKI" },
      ],
    });
    const { row } = call<{ row: Row }>("get", id);
    // Neither the other variant's barcode nor the carton's is the one the form shows.
    expect(row).toMatchObject({
      barcode: null,
      variant_count: 2,
      oem_code: "OEM-1",
    });
    const before = service.products.get(id);
    const again = save({
      id,
      version: row.version,
      sale_price: 11_000,
      barcode: "8690000000036",
      oem_code: "OEM-9",
    });
    expect(again).toMatchObject({
      sale_price: 11_000,
      barcode: "8690000000036",
      oem_code: "OEM-9",
    });
    const after = service.products.get(id);
    expect(after?.variants).toMatchObject([
      { sku: "LS-1-Y", salePrice: 11_000, status: "active" },
      { sku: "LS-1-K", salePrice: 12_000, status: "passive" },
    ]);
    expect(after?.units).toEqual(before?.units);
    expect(after?.barcodes).toHaveLength(3);
    expect(after?.barcodes).toEqual(
      expect.arrayContaining(before?.barcodes ?? [])
    );
    expect(after?.codes.map((code) => code.code)).toEqual([
      "OEM-9",
      "OEM-2",
      "ESKI",
    ]);
  });

  it("keeps what the form does not show: status, expiry, description, weight", () => {
    // The engine's copy sent these empty: a passive card came back active, its shelf life gone.
    const { save, service, call } = openRecord(PRODUCT);
    const id = service.products.save(
      productInput("ILAC", {
        status: "passive",
        tracking: "lot",
        expiryKind: "shelf_life",
        shelfLifeDays: 90,
        issueRule: "fifo",
        weightGrams: 250,
        description: "Serin yerde",
        supportDays: 30,
        otv: { kind: "percent", rate: 500 as never, code: null },
      })
    );
    const before = service.products.get(id);
    const { row } = call<{ row: Row }>("get", id);
    const after = save({ id, version: row.version, name: "Serum" });
    expect(after).toMatchObject({ active: false, description: "Serin yerde" });
    const { name, version, updatedAt, ...rest } = service.products.get(
      id
    ) as NonNullable<typeof before>;
    void version;
    void updatedAt;
    expect(name).toBe("Serum");
    expect(before).toMatchObject(rest);
    // The form can turn it on again, and empty a text.
    expect(
      save({ id, version: after.version, active: true, description: null })
    ).toMatchObject({ active: true, description: null });
  });

  it("changes the first barcode in its place, clears it and adds one", () => {
    const { save, service, call } = openRecord(PRODUCT);
    const id = service.products.save(
      productInput("CAY", {
        barcodes: [
          { code: "111", variantKey: "default" },
          { code: "222", variantKey: "default" },
        ],
      })
    );
    const { row } = call<{ row: Row }>("get", id);
    expect(row.barcode).toBe("111");
    const changed = save({ id, version: row.version, barcode: "999" });
    expect(changed.barcode).toBe("999");
    expect(service.products.get(id)?.barcodes.map((each) => each.code)).toEqual(
      ["999", "222"]
    );
    const cleared = save({ id, version: changed.version, barcode: null });
    expect(cleared.barcode).toBe("222");
    const none = save({ id, version: cleared.version, barcode: null });
    expect(none.barcode).toBeNull();
    expect(save({ id, version: none.version, barcode: " 333 " }).barcode).toBe(
      "333"
    );
  });

  it("names a refusal's fields as the record does", () => {
    const { save, refused, service, log, record } = openRecord(PRODUCT);
    save({ code: "A1", name: "Bir", barcode: "111" });
    const twice = refused("save", { code: "a1", name: "İki", barcode: "111" });
    expect(twice).toMatchObject({
      code: "INVALID",
      message: "Bu ürün kodu başka bir üründe kullanılıyor.",
      fields: ["code", "barcode"],
    });
    expect(
      refused("save", {
        name: "Üç",
        group: "01a26e49-0000-7000-8000-000000000000",
      }).fields
    ).toEqual(["group"]);
    const direct = (values: Record<string, unknown>): unknown => {
      try {
        record.save({ id: null, version: null, values }, null);
      } catch (error) {
        return (error as { fields: { field: string }[] }).fields.map(
          (issue) => issue.field
        );
      }
      return null;
    };
    expect(direct({ name: "X", unit: "arşın" })).toEqual(["unit"]);
    expect(
      direct({
        name: "X",
        sale_price: -1,
        purchase_price: -1,
        vat_rate: -1,
        work_hours: 0,
        components: [{ product: "yok", quantity: 1 }],
      })
    ).toEqual([
      "vat_rate",
      "work_hours",
      "components",
      "purchase_price",
      "sale_price",
    ]);
    // A field the record has no name for stays as the card calls it.
    log.refuse({
      type: "product.product.saving",
      message: "Olmaz",
      field: "variants.default.axisValues",
    });
    expect(direct({ name: "X" })).toEqual(["variants.default.axisValues"]);
    log.clear();
    expect(service.products.list().total).toBe(1);
  });

  it("answers a fault as it is, and a card gone or of another kind as not there", () => {
    const { record } = openRecord(PRODUCT, { kinds: ["stock", "consumable"] });
    expect(() =>
      record.save(
        { id: null, version: null, values: { name: "X", kind: "service" } },
        null
      )
    ).toThrow(TypeError);
    expect(() =>
      record.save(
        { id: "x", version: 1, values: {} },
        { id: "01a26e49-0000-7000-8000-000000000000", version: 1 }
      )
    ).toThrow("Ürün bulunamadı.");
  });

  it("takes a unit of the file's own by its symbol and keeps the card's", () => {
    // The engine's copy knew the shipped units only.
    const { data, service } = openService();
    service.units.save({
      id: null,
      name: "Gün",
      symbol: "gün",
      kind: "time",
      decimals: 0,
    });
    const record = productRecord(data, service);
    const id = record.save(
      { id: null, version: null, values: { name: "Koltuk", unit: "GÜN" } },
      null
    );
    expect(record.get(id)?.unit).toBe("gün");
    record.save(
      { id, version: 1, values: { name: "Bebek koltuğu" } },
      record.get(id)
    );
    expect(record.get(id)).toMatchObject({
      name: "Bebek koltuğu",
      unit: "gün",
    });
  });
});

describe("the record's codes", () => {
  it("makes P- codes after the highest of the file, removed ones too", () => {
    const { save, call, service } = openRecord(PRODUCT, { codePrefix: "P-" });
    expect(save({ name: "Bir" }).code).toBe("P-000001");
    save({ name: "Elle", code: "p-000123" });
    const last = save({ name: "Üç" });
    expect(last.code).toBe("P-000124");
    call("remove", { id: last.id, version: last.version });
    expect(save({ name: "Dört" }).code).toBe("P-000125");
    // Not a number of the series, and one too long to count from.
    save({ name: "Harfli", code: "P-900A" });
    save({ name: "Uzun", code: "P-99999999999999999999" });
    // A stock code another card's variant took is passed over.
    service.products.save(
      productInput("X", {
        variants: [{ id: null, key: "default", sku: "P-000126" }],
      })
    );
    expect(save({ name: "Beş" }).code).toBe("P-000127");
    // The code stays what it was.
    const row = save({ name: "Altı" });
    expect(save({ id: row.id, version: row.version, code: "BASKA" }).code).toBe(
      row.code
    );
  });

  it("finds the highest number among codes of any length, through the index", () => {
    const { db, save, service } = openRecord(PRODUCT);
    for (const code of ["K-9", "K-0000012", "K-11X", "K-", "KA-900"])
      save({ name: code, code });
    expect(service.products.nextCode({ prefix: "K-" })).toBe("K-000013");
    // A removed card's code is not given again: the index holds it too.
    const plan = db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT 1 FROM product_product WHERE LENGTH(code_key) = 9
         AND code_key >= 'k-0' AND code_key < 'k-:' ORDER BY code_key DESC LIMIT 1`
      )
      .all() as { detail: string }[];
    expect(plan).toHaveLength(1);
    expect(plan[0]?.detail).toContain("product_product_code_length_idx");
  });

  it("keeps the U series without a prefix; a series is checked", () => {
    const { save, service } = openRecord(PRODUCT);
    expect(save({ name: "Bir" }).code).toBe("U000001");
    expect(service.products.nextCode()).toBe("U000002");
    expect(service.products.nextCode({ prefix: "MP-", width: 3 })).toBe(
      "MP-001"
    );
    expect(() => service.products.nextCode({ prefix: " " })).toThrow(TypeError);
    expect(() => service.products.nextCode({ prefix: 1 as never })).toThrow(
      TypeError
    );
    for (const width of [0, 16, 1.5])
      expect(() => service.products.nextCode({ prefix: "P-", width })).toThrow(
        "products.nextCode: width is 1 to 15"
      );
  });
});

describe("the record's list", () => {
  const filled = () => {
    const opened = openRecord(PRODUCT, {
      onHand: (ids) => new Map(ids.slice(0, 1).map((id) => [id, 50_000])),
      extra: {
        filter: ({ critical }) =>
          critical === true
            ? opened.service.products
                .list({ query: "çay" })
                .rows.map((row) => row.id)
            : null,
      },
    });
    const { service, save } = opened;
    const drinks = service.groups.save({
      id: null,
      parentId: null,
      name: "İçecek",
    });
    const foods = service.groups.save({
      id: null,
      parentId: null,
      name: "Gıda",
    });
    save({ code: "3", name: "Çay", group: drinks, sale_price: 900_000 });
    save({ code: "1", name: "Şeker", group: foods, sale_price: 10_000_000 });
    save({ code: "2", name: "Ispanak", active: false });
    save({ code: "4", name: "Taşıma", kind: "service", sale_price: 5 });
    return { ...opened, drinks, foods };
  };

  it("sorts by its columns both ways (the engine's copy came always by name)", () => {
    const { list } = filled();
    const by = (field: string, direction = "asc"): unknown[] =>
      names(list({ sort: { field, direction } }));
    expect(PRODUCT_SORT_FIELDS).toEqual(["code", "name", "sale_price"]);
    expect(by("name")).toEqual(["Çay", "Ispanak", "Şeker", "Taşıma"]);
    expect(by("name", "desc")).toEqual(["Taşıma", "Şeker", "Ispanak", "Çay"]);
    expect(by("code")).toEqual(["Şeker", "Ispanak", "Çay", "Taşıma"]);
    expect(by("sale_price")).toEqual(["Ispanak", "Taşıma", "Çay", "Şeker"]);
    expect(by("sale_price", "desc")).toEqual([
      "Şeker",
      "Çay",
      "Taşıma",
      "Ispanak",
    ]);
    // A column the card has no order for comes by name.
    expect(by("brand")).toEqual(by("name"));
  });

  it("pages by a price cursor without losing a row", () => {
    const { service } = filled();
    const sort = "price";
    for (const direction of ["asc", "desc"] as const) {
      const whole = service.products
        .list({ sort, direction })
        .rows.map((row) => row.id);
      const walked: string[] = [];
      let after = null;
      do {
        const page = service.products.list({
          sort,
          direction,
          limit: 1,
          after,
        });
        walked.push(...page.rows.map((row) => row.id));
        after = page.next;
      } while (after !== null);
      expect(walked).toEqual(whole);
    }
  });

  it("filters by kinds, groups, state and the engine's own filter", () => {
    const { list, drinks, foods, service } = filled();
    expect(names(list({ filters: { group: [drinks, foods] } }))).toEqual([
      "Çay",
      "Şeker",
    ]);
    expect(names(list({ filters: { group: [foods] } }))).toEqual(["Şeker"]);
    expect(names(list({ filters: { active: false } }))).toEqual(["Ispanak"]);
    expect(list({ filters: { active: true } }).total).toBe(3);
    expect(names(list({ filters: { critical: true } }))).toEqual(["Çay"]);
    expect(service.products.list({ kind: [] }).total).toBe(0);
    expect(service.products.list({ groupId: [] }).total).toBe(0);
    expect(service.products.list({ groupId: foods }).total).toBe(1);
  });

  it("shows what is in stock through the engine's gate", () => {
    const { list, call } = filled();
    const page = list();
    expect(page.rows.map((row) => row.on_hand)).toEqual([50_000, 0, 0, null]);
    expect(
      call<{ row: Row }>("get", (page.rows[1] as Row).id).row.on_hand
    ).toBe(50_000);
    const bare = openRecord(PRODUCT);
    expect(bare.save({ name: "X" })).not.toHaveProperty("on_hand");
  });
});

describe("the record's service way", () => {
  const services = (extra: ProductRecordExtra = {}) => {
    const goods = openRecord(PRODUCT, {
      kinds: ["stock", "consumable"],
      codePrefix: "P-",
    });
    const work = openRecord(
      SERVICE,
      {
        kinds: ["service"],
        codePrefix: ({ value }) =>
          value("is_package") === true ? "MP-" : "H-",
        extra,
      },
      goods
    );
    return { goods, work };
  };

  // The service engine's own test (services.test.ts), over the record's channels.
  it("keeps a service with its price with VAT, kind of work, hours and parts", () => {
    const { goods, work } = services();
    const oil = goods.save({ name: "Yağ" });
    const filter = goods.save({ name: "Filtre", unit: "takım" });
    const upkeep = work.save({
      name: "Periyodik bakım 10.000",
      work_type: "ONR",
      sale_price: 18_000_000,
      vat_rate: 2000,
      description: "Yağ ve filtre değişimi",
      work_hours: 2,
      components: [
        { product: oil.id, quantity: 40_000 },
        { product: filter.id, quantity: 10_000 },
      ],
    });
    expect(upkeep).toMatchObject({
      code: "H-000001",
      kind: "service",
      work_type: "ONR",
      sale_price: 18_000_000,
      price_includes_vat: true,
      work_hours: 2,
      component_cards: [
        {
          product: oil.id,
          code: "P-000001",
          name: "Yağ",
          quantity: 40_000,
          unit: "adet",
          is_gone: false,
        },
        { product: filter.id, unit: "takım", is_gone: false },
      ],
    });
    expect(
      work.save({ name: "Montaj", sale_price: 1, is_package: true }).code
    ).toBe("MP-000001");
    const plain = work.save({ name: "Rot balans", sale_price: 3_000_000 });
    expect(plain).toMatchObject({ code: "H-000002", components: [] });
    // Each record sees its own kinds only.
    expect(goods.list().total).toBe(2);
    expect(work.list().total).toBe(3);
    expect(work.refused("get", oil.id).code).toBe("NOT_FOUND");
    expect(goods.list({ filters: { kind: ["service"] } }).total).toBe(0);

    const cleared = work.save({
      id: upkeep.id,
      version: upkeep.version,
      name: "Periyodik bakım",
      work_type: null,
      work_hours: null,
      components: [],
    });
    expect(cleared).toMatchObject({
      work_type: null,
      work_hours: null,
      components: [],
      sale_price: 18_000_000,
    });
  });

  it("keeps a part removed since until the parts change", () => {
    const { goods, work } = services();
    const kept = goods.save({ name: "Kalan" });
    const gone = goods.save({ name: "Giden" });
    const parts = [
      { product: kept.id, quantity: 10_000 },
      { product: gone.id, quantity: 20_000 },
    ];
    const row = work.save({
      name: "Ön düzen",
      sale_price: 1,
      components: parts,
    });
    goods.call("remove", { id: gone.id, version: gone.version });
    const renamed = work.save({
      id: row.id,
      version: row.version,
      name: "Ön düzen ayarı",
      components: parts,
    });
    expect(renamed.component_cards).toMatchObject([
      { is_gone: false },
      { name: "Giden", is_gone: true },
    ]);
    const change = {
      id: row.id,
      version: renamed.version,
      components: [
        { product: kept.id, quantity: 30_000 },
        { product: gone.id, quantity: 20_000 },
      ],
    };
    expect(work.refused("save", change)).toMatchObject({
      message: "Parça bulunamadı; silinmiş ya da hiç eklenmemiş olabilir.",
      fields: ["components"],
    });
    const { components } = work.save({
      ...change,
      components: change.components.slice(0, 1),
    });
    expect(components).toEqual([{ product: kept.id, quantity: 30_000 }]);
  });

  it("marks the price's VAT when a price is given, and only then", () => {
    const { data, service } = openService();
    const id = service.products.save(
      productInput("E", { kind: "service", priceIncludesVat: false })
    );
    const record = productRecord(data, service, { kinds: ["service"] });
    const row = () => record.get(id) as Row;
    record.save({ id, version: 1, values: { name: "Yeni" } }, row());
    expect(row().price_includes_vat).toBe(false);
    record.save(
      { id, version: row().version, values: { sale_price: 12 } },
      row()
    );
    expect(row().price_includes_vat).toBe(true);
    const shop = productRecord(data, service, { priceIncludesVat: true });
    const made = shop.save(
      { id: null, version: null, values: { name: "Şampuan" } },
      null
    );
    expect(shop.get(made)?.price_includes_vat).toBe(true);
    shop.save(
      {
        id: made,
        version: shop.get(made)?.version as number,
        values: { purchase_price: 7 },
      },
      shop.get(made)
    );
    expect(shop.get(made)).toMatchObject({ purchase_price: 7 });
  });
});

describe("removing a card and taking an import back", () => {
  const MOVED = "Hareketi var; pasif yapın.";

  it("answers a removal a hook refuses (the engine's copy said it was done)", () => {
    const { save, refused, call, log } = openRecord(PRODUCT);
    const row = save({ name: "Hareketli" });
    log.refuse({ type: "product.product.removing", message: MOVED });
    expect(
      refused("remove", { id: row.id, version: row.version })
    ).toMatchObject({
      code: "CONFLICT",
      message: MOVED,
      reason: "productInUse",
    });
    expect(call("get", row.id)).toMatchObject({ ok: true });
  });

  it("takes back what the engine wrote beside an imported card, then the card", () => {
    // A table, as an engine's side rows are: an import tries its rows and rolls them back.
    const opened = openService();
    const { db } = opened;
    db.exec("CREATE TABLE opening (id TEXT PRIMARY KEY, quantity INTEGER)");
    const openings = (): unknown[] => db.prepare("SELECT * FROM opening").all();
    const { call, list, service, save } = openRecord(
      PRODUCT,
      {
        codePrefix: "P-",
        extra: {
          read: ({ id }) => ({
            opening:
              db.prepare("SELECT quantity FROM opening WHERE id = ?").get(id)
                ?.quantity ?? null,
          }),
          save: (id, { values, card }) => {
            if (card === null && typeof values.opening === "number")
              db.prepare("INSERT INTO opening VALUES (?, ?)").run(
                id,
                values.opening
              );
          },
          undoInsert: (id) => {
            db.prepare("DELETE FROM opening WHERE id = ?").run(id);
          },
        },
      },
      opened
    );
    const old = save({ code: "ESKI", name: "Eski", sale_price: 10_000 });
    const committed = call<{ ok: boolean; batchId: number }>("import-commit", {
      fileName: "urunler.xlsx",
      rows: [
        ["ESKI", "Eski", "2,00", null],
        ["F1", "Filtre", "12,34", "5"],
        [null, "Kodsuz", "1,00", null],
      ],
      mapping: { code: 0, name: 1, sale_price: 2, opening: 3 },
    });
    expect(committed.ok).toBe(true);
    expect(list().total).toBe(3);
    expect(list({ search: "kodsuz" }).rows[0]?.code).toBe("P-000001");
    expect(openings()).toMatchObject([{ quantity: 50_000 }]);
    expect(call("import-undo", committed.batchId)).toMatchObject({ done: 3 });
    expect(openings()).toEqual([]);
    expect(list().rows).toMatchObject([{ id: old.id, sale_price: 10_000 }]);
    expect(service.products.get(old.id)?.code).toBe("ESKI");
  });

  it("leaves a card used since the import, with what the engine wrote beside it", () => {
    const { data, service, log } = openService();
    const record = productRecord(data, service, {
      extra: {
        undoInsert: (id) => {
          service.products.setStatus([id], "passive");
        },
      },
    });
    const id = service.products.save(productInput("F1"));
    log.refuse({ type: "product.product.removing", message: MOVED });
    expect(() => {
      record.undoInsert({ id, version: 1 });
    }).toThrow(MOVED);
    expect(service.products.get(id)).toMatchObject({
      version: 1,
      status: "active",
    });
    log.clear();
  });
});

describe("finding a card for an import", () => {
  const idOf = (rows: readonly Row[], code: string) =>
    rows.find((row) => row.code === code)?.id;

  it("finds a name as a unique key compares it: letters, case and spaces", () => {
    const { save, record, call } = openRecord(PRODUCT);
    const NAMES = [
      "Işık  Çubuğu",
      "ISIK CUBUGU",
      "Işık Çubuğu 2",
      "Işık",
      "Çubuğu Işık",
      "A-1 vida",
      "A1 vida",
      "A 1 vida",
      "%",
      "Чай",
      "Çay bardağı".normalize("NFD"),
      "Bir iki üç dört beş altı yedi sekiz dokuz",
      "Bir iki üç dört beş altı yedi sekiz on",
    ];
    const rows = NAMES.map((name, at) =>
      save({ code: `N${String(at)}`, name })
    );
    // The word is in this card's code and brand, not its name.
    save({ code: "ISIK", name: "Lamba", brand: "Işık" });
    const gone = save({ code: "GONE", name: "Silinen" });
    call("remove", { id: gone.id, version: gone.version });
    const asked = [
      ...NAMES,
      ...NAMES.map((name) => name.toUpperCase()),
      " ışık   çubuğu ",
      "IŞIK ÇUBUĞU",
      "işik çubugu",
      "çay BARDAĞI",
      "yok",
      "",
    ];
    for (const value of asked)
      expect(new Set(record.find("name", value)), value).toEqual(
        new Set(
          rows
            .filter(
              ({ name }) => uniqueKey(name as string) === uniqueKey(value)
            )
            .map(({ id }) => id)
        )
      );
    expect(record.find("name", "ışık çubuğu")).toHaveLength(2);
    expect(record.find("name", "Silinen")).toEqual([]);
    call("restore", { id: gone.id, version: gone.version + 1 });
    expect(record.find("name", "SİLİNEN")).toEqual([gone.id]);
  });

  it("finds a code and the barcode the record shows, of its own kinds only", () => {
    const { save, record, data, service } = openRecord(PRODUCT);
    const tea = save({ code: "Çay-1", name: "Çay", barcode: "abc-9" });
    expect(record.find("code", " cay-1 ")).toEqual([tea.id]);
    expect(record.find("code", "cay1")).toEqual([]);
    expect(record.find("barcode", "ABC-9")).toEqual([tea.id]);
    expect(record.find("barcode", "ABC-8")).toEqual([]);
    expect(record.find("brand", "x")).toBeUndefined();
    // A carton's barcode is not the one the record shows.
    const carton = service.products.save({
      ...productInput("KOLI"),
      units: [{ unitId: unit("koli"), factor: q(40_000) }],
      barcodes: [{ code: "555", variantKey: "default", unitId: unit("koli") }],
    });
    expect(record.get(carton)).toMatchObject({ barcode: null });
    expect(record.find("barcode", "555")).toEqual([]);
    const services = productRecord(data, service, { kinds: ["service"] });
    expect(services.find("name", "Çay")).toEqual([]);
    expect(services.find("code", "Çay-1")).toEqual([]);
    expect(services.find("barcode", "abc-9")).toEqual([]);
  });

  it("an import finds its cards without listing them", () => {
    const opened = openService();
    const listed = vi.fn(opened.service.products.list);
    const { save, call, list } = openRecord(
      { ...PRODUCT, import: { key: "code", duplicates: ["barcode"] } },
      {},
      {
        ...opened,
        service: {
          ...opened.service,
          products: { ...opened.service.products, list: listed },
        },
      }
    );
    save({ code: "K1", name: "Kalem", barcode: "111" });
    save({ code: "K2", name: "Defter", barcode: "222" });
    const request = {
      fileName: "urunler.xlsx",
      rows: [
        ["K1", "Kalem mavi", "111"],
        ["Y1", "DEFTER", null],
        ["Y2", "Silgi", "111"],
        ["Y3", "Cetvel", null],
      ],
      mapping: { code: 0, name: 1, barcode: 2 },
    };
    const { rows } = call<{ rows: Record<string, unknown>[] }>(
      "import-preview",
      request
    );
    expect(listed).not.toHaveBeenCalled();
    const known = list().rows;
    expect(rows).toMatchObject([
      { action: "update", id: idOf(known, "K1") },
      { candidates: [{ id: idOf(known, "K2"), fields: ["name"] }] },
      { candidates: [{ id: idOf(known, "K1"), fields: ["barcode"] }] },
      { action: "create", candidates: [] },
    ]);
  });
});

describe("a richer card through the engine's own fields", () => {
  it("writes variants, units and barcodes the engine puts on the draft", () => {
    const RICH: RecordDefinition = defineRecord({
      ...(PRODUCT as RecordDefinition),
      fields: {
        ...PRODUCT.fields,
        carton: { kind: "code", label: "Koli barkodu" },
      },
    });
    const { save, service } = openRecord(RICH, {
      extra: {
        input: (draft, { value }) => ({
          ...draft,
          units: [{ unitId: unit("koli"), factor: q(120_000) }],
          barcodes: [
            ...(draft.barcodes ?? []),
            {
              code: value("carton") as string,
              variantKey: "default",
              unitId: unit("koli"),
            },
          ],
        }),
      },
    });
    save({ name: "Su", barcode: "111", carton: "222" });
    expect(service.barcodes.lookup("222")).toMatchObject({
      found: true,
      unitSymbol: "koli",
      factor: 120_000,
    });
  });
});
