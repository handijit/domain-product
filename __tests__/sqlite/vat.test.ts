import { DatabaseSync } from "node:sqlite";

import {
  createDataContext,
  migrateDataTables,
  migrateModule,
} from "@handijitcom/data/sqlite";
import { describe, expect, it } from "vitest";

import { vatText } from "../../lib";
import type { GroupId, ProductId } from "../../lib";
import {
  createProductService,
  dropInheritedVatRates,
  migrateProductSchema,
  PRODUCT_SCHEMA_STEPS,
} from "../../lib/sqlite";
import { productInput } from "../../lib/testing";
import { openService, p, pct, unit } from "../support/db";

/** The VAT in an amount that includes it, in kuruş. */
const vatIn = (total: number, rate: number): number =>
  Math.round((total * rate) / (10_000 + rate));

const group = (
  service: ReturnType<typeof openService>["service"],
  name: string,
  rates: object = {},
  parentId: GroupId | null = null
): GroupId => service.groups.save({ id: null, parentId, name, ...rates });

describe("the rate a card's new line takes", () => {
  it("is the card's, else its nearest group's, else the company's as it is now", () => {
    let company = 2000;
    const { service } = openService({ companyRate: () => pct(company) });
    const food = group(service, "Gıda", { vatRate: pct(100) });
    const bread = group(service, "Ekmek", {}, food);
    const add = (code: string, more: object = {}): ProductId =>
      service.products.save(productInput(code, more));
    const own = add("OWN", { groupId: bread, vatRate: pct(1000) });
    const ofGroup = add("GROUP", { groupId: bread });
    const free = add("FREE");
    const zero = add("ZERO", { vatRate: pct(0), exemptionCode: "351" });
    const read = (id: ProductId) => service.vat.of(id, "sale");

    expect(read(own)).toEqual({
      rate: 1000,
      source: "card",
      groupName: null,
      exemptionCode: null,
    });
    // The group that gives it is the one above the card's.
    expect([ofGroup, free, own].map((id) => vatText(read(id)!))).toEqual([
      "%1, Gıda grubundan",
      "%20, Firma ayarından",
      "%10, bu karta özel",
    ]);
    expect(read(ofGroup)).toMatchObject({ rate: 100, source: "group" });
    expect(read(free)).toMatchObject({ rate: 2000, source: "company" });
    // 0 is a rate, not "none".
    expect(read(zero)).toEqual({
      rate: 0,
      source: "card",
      groupName: null,
      exemptionCode: "351",
    });

    company = 1800;
    expect(read(free)?.rate).toBe(1800);
    expect(read(own)?.rate).toBe(1000);
    expect(service.barcodes.lookup("FREE")).toMatchObject({ vatRate: 1800 });
    expect(service.vat.of("gone" as ProductId, "sale")).toBeNull();
  });

  it("takes a group's other rate for buying, and its reason with 0 %", () => {
    const { service } = openService();
    const gold = group(service, "Külçe", {
      vatRate: pct(0),
      exemptionCode: "230",
    });
    const material = group(service, "Malzeme", { purchaseVatRate: pct(100) });
    const bar = service.products.save(productInput("BAR", { groupId: gold }));
    const flour = service.products.save(
      productInput("UN", { groupId: material })
    );
    expect(service.vat.of(bar, "sale")).toEqual({
      rate: 0,
      source: "group",
      groupName: "Külçe",
      exemptionCode: "230",
    });
    expect(service.vat.of(bar, "purchase")?.rate).toBe(0);
    expect(service.vat.of(flour, "purchase")).toMatchObject({
      rate: 100,
      source: "group",
    });
    expect(service.vat.of(flour, "sale")).toMatchObject({
      rate: 2000,
      source: "company",
    });
    expect(service.barcodes.lookup("UN", "purchase")).toMatchObject({
      vatRate: 100,
    });
  });

  it("asks the engine's class before the company, and is 0 in a program without VAT", () => {
    const { service } = openService({
      companyRate: () => pct(1000),
      classRate: (_, purpose) => (purpose === "purchase" ? pct(100) : null),
    });
    const id = service.products.save(productInput("UN"));
    expect(service.vat.of(id, "purchase")).toMatchObject({
      rate: 100,
      source: "group",
    });
    expect(service.vat.of(id, "sale")?.rate).toBe(1000);
    expect(vatText(service.vat.of(id, "purchase")!)).toBe("%1, grubundan");

    const without = openService({ companyRate: () => null }).service;
    const free = without.products.save(productInput("A"));
    expect(vatText(without.vat.of(free, "sale")!)).toBe("");
    expect(without.vat.of(free, "sale")).toEqual({
      rate: 0,
      source: "none",
      groupName: null,
      exemptionCode: null,
    });
  });

  it("needs the company's rate to be made", () => {
    const { data } = openService();
    expect(() => createProductService(data, {} as never)).toThrow(
      "companyRate is required"
    );
  });

  it("ends at a cycle a merge of two files made", () => {
    const { db, service } = openService();
    const a = group(service, "A");
    const b = group(service, "B", {}, a);
    db.prepare("UPDATE product_group SET parent_id = ? WHERE id = ?").run(b, a);
    const id = service.products.save(productInput("C", { groupId: b }));
    expect(service.vat.of(id, "sale")?.source).toBe("company");
  });
});

describe("rates on cards and groups", () => {
  it("keeps what a save leaves out and clears what it gives as null", () => {
    const { service } = openService();
    const id = service.products.save(productInput("A", { vatRate: pct(1000) }));
    const { variants } = service.products.get(id)!;
    const card = {
      ...productInput("A"),
      id,
      variants: [{ ...variants[0]!, key: "default" }],
    };
    service.products.save(card as never);
    expect(service.products.get(id)?.vatRate).toBe(1000);
    service.products.save({ ...card, vatRate: null } as never);
    expect(service.products.get(id)?.vatRate).toBeNull();

    const food = group(service, "Gıda", {
      vatRate: pct(0),
      purchaseVatRate: pct(100),
      exemptionCode: "351",
    });
    const read = () =>
      service.groups.list().find(({ id: each }) => each === food);
    service.groups.save({ id: food, parentId: null, name: "Yiyecek" });
    expect(read()).toMatchObject({
      name: "Yiyecek",
      vatRate: 0,
      purchaseVatRate: 100,
      exemptionCode: "351",
    });
    service.groups.save({
      id: food,
      parentId: null,
      name: "Yiyecek",
      vatRate: null,
      purchaseVatRate: null,
      exemptionCode: null,
    });
    expect(read()).toMatchObject({
      vatRate: null,
      purchaseVatRate: null,
      exemptionCode: null,
    });
  });

  it.each([
    ["vatRate", { vatRate: pct(20_000) }],
    ["purchaseVatRate", { purchaseVatRate: pct(-1) }],
    ["exemptionCode", { exemptionCode: "35" }],
  ])("refuses a group's wrong %s", (field, rates) => {
    const { service } = openService();
    expect(() => group(service, "G", rates)).toThrow(
      expect.objectContaining({
        code: "INVALID",
        fields: [expect.objectContaining({ field })],
      })
    );
  });

  it("throws for an exemption code that is not text", () => {
    const { service } = openService();
    expect(() => group(service, "G", { exemptionCode: 351 })).toThrow(
      "exemptionCode must be a string"
    );
  });

  it("leaves a removed group's rate with its cards and sub-groups", () => {
    const { service } = openService();
    const food = group(service, "Gıda", {
      vatRate: pct(0),
      exemptionCode: "351",
    });
    const bread = group(service, "Ekmek", {}, food);
    const own = group(service, "Ayrı", { vatRate: pct(1000) }, food);
    const inFood = service.products.save(productInput("A", { groupId: food }));
    const twenty = service.products.save(
      productInput("T", { groupId: food, vatRate: pct(2000) })
    );
    const inBread = service.products.save(
      productInput("B", { groupId: bread })
    );
    const inOwn = service.products.save(productInput("C", { groupId: own }));
    const read = () =>
      [inFood, twenty, inBread, inOwn].map((id) => {
        const vat = service.vat.of(id, "sale");
        return [vat?.rate, vat?.exemptionCode];
      });
    const before = read();
    service.groups.remove(food);
    expect(read()).toEqual(before);
    expect(before).toEqual([
      [0, "351"],
      [2000, null],
      [0, "351"],
      [1000, null],
    ]);

    const taxed = group(service, "Vergili", { vatRate: pct(100) });
    const last = service.products.save(productInput("D", { groupId: taxed }));
    service.groups.remove(taxed);
    expect(service.products.get(last)).toMatchObject({
      vatRate: 100,
      exemptionCode: null,
    });
  });
});

describe("dropInheritedVatRates", () => {
  const open = () => {
    const opened = openService();
    const cheap = group(opened.service, "Ekmek", { vatRate: pct(100) });
    const add = (code: string, more: object): ProductId =>
      opened.service.products.save(productInput(code, more));
    return { ...opened, cheap, add };
  };

  it("keeps a 20 % card in a 1 % group: 120 TL keeps 20,00 of VAT, not 1,19", () => {
    const { db, service, cheap, add } = open();
    const cake = add("PASTA", { groupId: cheap, vatRate: pct(2000) });
    expect(dropInheritedVatRates(db, { companyRate: () => pct(2000) })).toBe(0);
    expect(service.products.get(cake)?.vatRate).toBe(2000);
    expect(vatIn(120_00, service.vat.of(cake, "sale")!.rate)).toBe(20_00);
    expect(vatIn(120_00, 100)).toBe(1_19);
  });

  it("empties only the cards whose rate stays the same without it", () => {
    const { db, service, cheap, add } = open();
    const cards = {
      sameAsCompany: add("A", { vatRate: pct(2000) }),
      sameAsGroup: add("B", { groupId: cheap, vatRate: pct(100) }),
      other: add("C", { vatRate: pct(1000) }),
      zero: add("D", { vatRate: pct(0) }),
      withReason: add("E", { vatRate: pct(2000), exemptionCode: "351" }),
      empty: add("F", { groupId: cheap }),
    };
    const material = group(service, "Malzeme", { purchaseVatRate: pct(100) });
    // Buying it would go from 20 % to 1 %.
    const bought = add("G", { groupId: material, vatRate: pct(2000) });
    const rates = () =>
      [...Object.values(cards), bought].flatMap((id) => [
        service.vat.of(id, "sale")?.rate,
        service.vat.of(id, "purchase")?.rate,
      ]);
    const before = rates();
    const version = service.products.get(cards.sameAsCompany)?.version;

    expect(dropInheritedVatRates(db, { companyRate: () => pct(2000) })).toBe(2);
    expect(rates()).toEqual(before);
    expect(
      Object.values(cards).map((id) => service.products.get(id)?.vatRate)
    ).toEqual([null, null, 1000, 0, 2000, null]);
    expect(service.products.get(bought)?.vatRate).toBe(2000);
    expect(service.products.get(cards.sameAsCompany)?.version).toBe(version);
    // A second run finds nothing.
    expect(dropInheritedVatRates(db, { companyRate: () => pct(2000) })).toBe(0);
  });

  it("does nothing in a program without VAT", () => {
    const { db, service, add } = open();
    const id = add("A", { vatRate: pct(0) });
    expect(dropInheritedVatRates(db, { companyRate: () => null })).toBe(0);
    expect(service.products.get(id)?.vatRate).toBe(0);
  });
});

describe("schema step 7", () => {
  const openFile36 = (): DatabaseSync => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateDataTables(db);
    migrateModule(db, {
      name: "product",
      steps: PRODUCT_SCHEMA_STEPS.slice(0, 6),
    });
    return db;
  };

  it("keeps a 3.6 file's cards with their rates, and takes one without", () => {
    const db = openFile36();
    const at = "2026-12-01T00:00:00.000Z";
    const id = "0193a3c4-7e21-7a3b-9c4d-0000000000b1";
    db.prepare(
      `INSERT INTO product_product (id, version, created_at, updated_at, code, code_key, name, base_unit_id, vat_rate, work_type, work_hours)
       VALUES (?, 3, ?, ?, 'A', 'a', 'A', ?, 1000, 'BAKIM', 2)`
    ).run(id, at, at, unit("adet"));
    const indexes = () =>
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'product_product' ORDER BY name"
        )
        .all();
    const before = indexes();
    expect(migrateProductSchema(db)).toEqual({ from: 6, to: 7 });
    expect(indexes()).toEqual(before);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    const service = createProductService(createDataContext(db), {
      companyRate: () => pct(2000),
    });
    expect(service.products.get(id as never)).toMatchObject({
      version: 3,
      vatRate: 1000,
      workType: "BAKIM",
      workHours: 2,
    });
    const free = service.products.save(
      productInput("B", {
        variants: [{ id: null, key: "default", sku: "B", salePrice: p(1) }],
      })
    );
    expect(service.products.get(free)?.vatRate).toBeNull();
  });

  it("refuses a table whose rate column is not the module's", () => {
    const db = openFile36();
    db.exec("ALTER TABLE product_product RENAME COLUMN vat_rate TO tax_rate");
    expect(() => migrateProductSchema(db)).toThrow("product schema step 7");
  });
});
