import { describe, expect, it } from "vitest";

import type { PriceListId, PriceListLineInput, ProductId } from "../../lib";
import { productInput } from "../../lib/testing";
import { openService, p, pct, q } from "../support/db";

// Price lists and a line's price (the bookkeeping engine's `catalog.priceList` and
// `catalog.resolvePrice`): account, list, day and least quantity.

const failure = (
  work: () => unknown
): { code: string; fields: { field: string; message: string }[] } => {
  try {
    work();
  } catch (error) {
    return error as never;
  }
  throw new Error("expected a refusal");
};

const setup = () => {
  const opened = openService();
  const { service } = opened;
  const product = service.products.save(
    productInput("KALEM", {
      variants: [
        {
          id: null,
          key: "default",
          sku: "KALEM",
          salePrice: p(100_000),
        },
      ],
    })
  );
  const list = service.priceLists.save({
    id: null,
    name: "Bayi",
    currency: "TRY",
  });
  const line = (
    input: Partial<PriceListLineInput> & { price: PriceListLineInput["price"] }
  ) =>
    service.priceLists.saveLine({
      id: null,
      priceListId: list,
      productId: product,
      ...input,
    });
  return { ...opened, product, list, line };
};

describe("price lists", () => {
  it("adds, reads, lists and changes a list", () => {
    const { service, list } = setup();
    expect(service.priceLists.get(list)).toEqual({
      id: list,
      version: 1,
      name: "Bayi",
      currency: "TRY",
      pricesIncludeVat: false,
      validFrom: null,
      validTo: null,
      lineCount: 0,
    });
    const usd = service.priceLists.save({
      id: null,
      name: "  Çanakkale ihracat ",
      currency: "usd",
      pricesIncludeVat: true,
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
    });
    expect(service.priceLists.get(usd)).toMatchObject({
      name: "Çanakkale ihracat",
      currency: "USD",
      pricesIncludeVat: true,
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
    });
    // Turkish order of the names; words fold; a day keeps the lists that hold on it.
    expect(service.priceLists.list().map((row) => row.name)).toEqual([
      "Bayi",
      "Çanakkale ihracat",
    ]);
    expect(
      service.priceLists.list({ query: "CANAK" }).map((row) => row.id)
    ).toEqual([usd]);
    expect(service.priceLists.list({ query: "hracat" })).toEqual([]);
    expect(service.priceLists.list({ query: "  " })).toHaveLength(2);
    expect(
      service.priceLists.list({ activeOn: "2027-01-01" }).map((row) => row.id)
    ).toEqual([list]);
    expect(service.priceLists.list({ activeOn: "2026-12-31" })).toHaveLength(2);
    expect(service.priceLists.list({ activeOn: "2026-01-01" })).toHaveLength(2);
    expect(service.priceLists.list({ activeOn: "2025-12-31" })).toHaveLength(1);
    // A save that leaves the VAT basis out keeps it; null days open the list again.
    service.priceLists.save({
      id: usd,
      version: 1,
      name: "İhracat",
      currency: "USD",
      validFrom: null,
    });
    expect(service.priceLists.get(usd)).toMatchObject({
      version: 2,
      name: "İhracat",
      pricesIncludeVat: true,
      validFrom: null,
      validTo: null,
    });
    expect(() =>
      service.priceLists.save({
        id: usd,
        version: 1,
        name: "X",
        currency: "USD",
      })
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
  });

  it("refuses a missing or taken name, a wrong currency, a wrong day and a reversed range at once", () => {
    const { service } = setup();
    expect(
      failure(() =>
        service.priceLists.save({
          id: null,
          name: "BAYİ",
          currency: "TL",
          validFrom: "2026-02-30",
          validTo: "2026/03/01",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["name", "currency", "validFrom", "validTo"]);
    expect(
      failure(() =>
        service.priceLists.save({ id: null, name: " ", currency: "EUR" })
      ).fields
    ).toEqual([{ field: "name", message: "Fiyat listesinin adını yazın." }]);
    expect(
      failure(() =>
        service.priceLists.save({
          id: null,
          name: "x".repeat(81),
          currency: "EUR",
          validFrom: "2026-03-02",
          validTo: "2026-03-01",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["name", "validTo"]);
    // 80 characters and a one-day list are fine.
    expect(
      service.priceLists.save({
        id: null,
        name: "x".repeat(80),
        currency: "EUR",
        validFrom: "2026-03-01",
        validTo: "2026-03-01",
      })
    ).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      failure(() =>
        service.priceLists.save({
          id: "0193a3c4-7e21-7a3b-9c4d-0000000000ff" as PriceListId,
          name: "Yok",
          currency: "TRY",
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(() =>
      service.priceLists.save({
        id: "x" as PriceListId,
        name: "A",
        currency: "TRY",
      })
    ).toThrow(TypeError);
    expect(() =>
      service.priceLists.save({ id: null, name: 1 as never, currency: "TRY" })
    ).toThrow(TypeError);
    expect(() =>
      service.priceLists.save({
        id: null,
        name: "A",
        currency: "TRY",
        pricesIncludeVat: "evet" as never,
      })
    ).toThrow(TypeError);
    expect(() => service.priceLists.save(null as never)).toThrow(TypeError);
    expect(() => service.priceLists.list({ activeOn: "bugün" })).toThrow(
      TypeError
    );
  });

  it("keeps a list's currency once it has lines, and frees a removed name", () => {
    const { service, list, line } = setup();
    line({ price: p(90_000) });
    expect(service.priceLists.get(list)!.lineCount).toBe(1);
    expect(
      failure(() =>
        service.priceLists.save({ id: list, name: "Bayi", currency: "EUR" })
      ).fields
    ).toEqual([
      {
        field: "currency",
        message:
          "Satırı olan listenin para birimi değiştirilemez. Yeni para birimi için yeni liste açın.",
      },
    ]);
    // The same currency in lower case is no change.
    service.priceLists.save({ id: list, name: "Bayi", currency: "try" });
    service.priceLists.remove(list);
    expect(service.priceLists.get(list)).toBeNull();
    expect(service.priceLists.lines(list)).toEqual([]);
    expect(service.priceLists.list()).toEqual([]);
    expect(
      service.priceLists.save({ id: null, name: "Bayi", currency: "EUR" })
    ).not.toBe(list);
    expect(failure(() => service.priceLists.remove(list)).code).toBe(
      "NOT_FOUND"
    );
  });
});

describe("price list lines", () => {
  it("adds, lists and changes lines, by product, least quantity and day", () => {
    const { service, list, product, line } = setup();
    const other = service.products.save(
      productInput("ADAPTÖR", { name: "Adaptör" })
    );
    const ten = line({
      price: p(85_000),
      minQuantity: q(100_000),
      discountRate: pct(500),
    });
    const base = line({ price: p(90_000) });
    const adaptor = service.priceLists.saveLine({
      id: null,
      priceListId: list,
      productId: other,
      price: p(0),
    });
    expect(service.priceLists.lines(list).map((row) => row.id)).toEqual([
      adaptor,
      base,
      ten,
    ]);
    expect(service.priceLists.lines(list, { productId: product })).toEqual([
      {
        id: base,
        version: 1,
        priceListId: list,
        productId: product,
        productCode: "KALEM",
        productName: "Ürün KALEM",
        price: 90_000,
        minQuantity: 0,
        discountRate: 0,
        validFrom: null,
        validTo: null,
      },
      expect.objectContaining({
        id: ten,
        minQuantity: 100_000,
        discountRate: 500,
      }),
    ]);
    service.priceLists.saveLine({
      id: base,
      version: 1,
      priceListId: list,
      productId: product,
      price: p(95_000),
      validTo: "2026-06-30",
    });
    expect(
      service.priceLists.lines(list, { productId: product })[0]
    ).toMatchObject({ version: 2, price: 95_000, validTo: "2026-06-30" });
    // A removed product's lines leave the list and its count.
    service.products.remove([other]);
    expect(service.priceLists.get(list)!.lineCount).toBe(2);
    service.priceLists.removeLine(ten);
    expect(service.priceLists.lines(list).map((row) => row.id)).toEqual([base]);
    expect(failure(() => service.priceLists.removeLine(ten)).code).toBe(
      "NOT_FOUND"
    );
  });

  it("refuses overlapping days for one product and least quantity, and takes days that only touch", () => {
    const { line } = setup();
    line({ price: p(1), validFrom: "2026-01-01", validTo: "2026-06-30" });
    // Another least quantity is another price.
    line({ price: p(1), minQuantity: q(10_000), validFrom: "2026-03-01" });
    expect(
      failure(() =>
        line({ price: p(2), validFrom: "2026-06-30", validTo: "2026-12-31" })
      ).fields
    ).toEqual([
      {
        field: "validFrom",
        message:
          "Bu ürünün aynı en az miktarla, tarihleri çakışan bir fiyatı listede var. Tarihleri ayırın ya da o satırı düzeltin.",
      },
    ]);
    expect(failure(() => line({ price: p(2) })).fields[0]?.field).toBe(
      "validFrom"
    );
    expect(
      failure(() => line({ price: p(2), validTo: "2026-01-01" })).fields[0]
        ?.field
    ).toBe("validFrom");
    line({ price: p(2), validFrom: "2026-07-01" });
    line({ price: p(3), validTo: "2025-12-31" });
  });

  it("refuses a missing product, a negative price, quantity or discount, a discount past %100 and wrong days at once", () => {
    const { service, line, list, product } = setup();
    const gone = service.products.save(productInput("GONE"));
    service.products.remove([gone]);
    expect(
      failure(() =>
        line({
          productId: gone,
          price: -1 as never,
          minQuantity: -1 as never,
          discountRate: 10_001 as never,
          validFrom: "2026-13-01",
          validTo: "x",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual([
      "productId",
      "price",
      "minQuantity",
      "discountRate",
      "validFrom",
      "validTo",
    ]);
    expect(
      failure(() =>
        line({
          price: p(1),
          validFrom: "2026-02-01",
          validTo: "2026-01-31",
        })
      ).fields
    ).toEqual([
      {
        field: "validTo",
        message: "Bitiş tarihi başlangıç tarihinden önce olamaz.",
      },
    ]);
    // %100 and a price of 0 are the bounds.
    line({ price: p(0), discountRate: pct(10_000) });
    expect(
      failure(() =>
        line({
          price: 1.5 as never,
          discountRate: -1 as never,
          minQuantity: 0.5 as never,
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["price", "minQuantity", "discountRate"]);
    // A line on a missing list, or one moved to another list, is not found.
    const otherList = service.priceLists.save({
      id: null,
      name: "Perakende",
      currency: "TRY",
    });
    const id = line({ price: p(5), minQuantity: q(50_000) });
    expect(
      failure(() =>
        service.priceLists.saveLine({
          id,
          priceListId: otherList,
          productId: product,
          price: p(5),
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      failure(() =>
        service.priceLists.saveLine({
          id: null,
          priceListId: "0193a3c4-7e21-7a3b-9c4d-0000000000ff" as PriceListId,
          productId: product,
          price: p(5),
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(() =>
      service.priceLists.saveLine({
        id: "x" as never,
        priceListId: list,
        productId: product,
        price: p(5),
      })
    ).toThrow(TypeError);
    expect(() => service.priceLists.saveLine(null as never)).toThrow(TypeError);
  });
});

describe("resolving a line's price", () => {
  const resolveSetup = () => {
    const s = setup();
    // Bayi: 90,00 from 1; 85,00 and 5 % from 10; 80,00 and 10 % from 100 (until the year's end).
    s.line({ price: p(900_000) });
    s.line({
      price: p(850_000),
      minQuantity: q(100_000),
      discountRate: pct(500),
    });
    s.line({
      price: p(800_000),
      minQuantity: q(1_000_000),
      discountRate: pct(1000),
      validTo: "2026-12-31",
    });
    return s;
  };

  it("takes the account's list, the largest least quantity not above the quantity, and its discount", () => {
    const { service, product, list } = resolveSetup();
    const at = (quantity: number, date = "2026-11-14") =>
      service.priceLists.resolve({
        productId: product,
        accountPriceListId: list,
        date,
        quantity: q(quantity),
      });
    expect(at(10_000)).toEqual({
      price: 900_000,
      currency: "TRY",
      priceIncludesVat: false,
      discountRates: [],
      source: "price_list",
      priceListId: list,
      lineId: expect.any(String),
      minQuantity: 0,
    });
    // Just below, at and above each least quantity.
    expect(at(99_999).price).toBe(900_000);
    expect(at(100_000)).toMatchObject({ price: 850_000, discountRates: [500] });
    expect(at(999_999).price).toBe(850_000);
    expect(at(1_000_000)).toMatchObject({
      price: 800_000,
      discountRates: [1000],
      minQuantity: 1_000_000,
    });
    expect(at(0).price).toBe(900_000);
    // The 100-piece price ends with the year: on 1 January the 10-piece one holds.
    expect(at(1_000_000, "2026-12-31").price).toBe(800_000);
    expect(at(1_000_000, "2027-01-01").price).toBe(850_000);
  });

  it("tries the document's list, then the account's, then the card; the account's discount comes last", () => {
    const { service, product, list } = resolveSetup();
    const special = service.priceLists.save({
      id: null,
      name: "Kampanya",
      currency: "EUR",
      pricesIncludeVat: true,
      validFrom: "2026-11-01",
      validTo: "2026-11-30",
    });
    service.priceLists.saveLine({
      id: null,
      priceListId: special,
      productId: product,
      price: p(20_000),
      minQuantity: q(50_000),
    });
    const resolve = (quantity: number, date: string) =>
      service.priceLists.resolve({
        productId: product,
        priceListId: special,
        accountPriceListId: list,
        accountDiscountRate: pct(250),
        date,
        quantity: q(quantity),
      });
    expect(resolve(50_000, "2026-11-30")).toMatchObject({
      price: 20_000,
      currency: "EUR",
      priceIncludesVat: true,
      discountRates: [250],
      priceListId: special,
    });
    // Below the campaign's least quantity, or after its days: the account's list.
    expect(resolve(49_999, "2026-11-30")).toMatchObject({
      price: 900_000,
      currency: "TRY",
      priceIncludesVat: false,
      priceListId: list,
    });
    expect(resolve(100_000, "2026-12-01")).toMatchObject({
      price: 850_000,
      discountRates: [500, 250],
      priceListId: list,
    });
    // No list holds: the card's sale price, in the card's currency and VAT basis.
    expect(
      service.priceLists.resolve({
        productId: product,
        priceListId: special,
        accountDiscountRate: pct(250),
        date: "2026-10-31",
        quantity: q(50_000),
      })
    ).toEqual({
      price: 100_000,
      currency: "TRY",
      priceIncludesVat: false,
      discountRates: [250],
      source: "card",
      priceListId: null,
      lineId: null,
      minQuantity: null,
    });
    // The same list twice is tried once; a removed list is passed over.
    service.priceLists.remove(special);
    expect(resolve(50_000, "2026-11-15").priceListId).toBe(list);
  });

  it("gives the card's variant, its sole variant, or none", () => {
    const { service } = openService();
    const sized = service.products.save(
      productInput("TİŞÖRT", {
        currency: "EUR",
        priceIncludesVat: true,
        variants: [
          { id: null, key: "s", sku: "T-S", salePrice: p(10_000) },
          { id: null, key: "m", sku: "T-M", salePrice: p(12_000) },
        ],
      })
    );
    const [small, medium] = service.products.get(sized)!.variants;
    const base = { productId: sized, date: "2026-11-14", quantity: q(10_000) };
    expect(
      service.priceLists.resolve({ ...base, variantId: medium!.id })
    ).toMatchObject({
      price: 12_000,
      currency: "EUR",
      priceIncludesVat: true,
      source: "card",
    });
    expect(
      service.priceLists.resolve({ ...base, variantId: small!.id }).price
    ).toBe(10_000);
    expect(service.priceLists.resolve(base)).toMatchObject({
      price: null,
      source: "none",
      discountRates: [],
    });
    const free = service.products.save(productInput("BEDAVA"));
    expect(
      service.priceLists.resolve({
        productId: free,
        accountDiscountRate: pct(10_000),
        date: "2026-11-14",
        quantity: q(10_000),
      })
    ).toMatchObject({ price: null, source: "none", discountRates: [10_000] });
    expect(
      failure(() =>
        service.priceLists.resolve({
          ...base,
          productId: free,
          variantId: small!.id,
        })
      ).code
    ).toBe("NOT_FOUND");
    service.products.remove([free]);
    expect(
      failure(() => service.priceLists.resolve({ ...base, productId: free }))
        .code
    ).toBe("NOT_FOUND");
    expect(
      failure(() =>
        service.priceLists.resolve({
          ...base,
          productId: "0193a3c4-7e21-7a3b-9c4d-0000000000ff" as ProductId,
        })
      ).code
    ).toBe("NOT_FOUND");
  });

  it("refuses a wrong day, quantity or account discount as a programmer's mistake", () => {
    const { service, product } = resolveSetup();
    const base = { productId: product, date: "2026-11-14", quantity: q(1) };
    expect(() =>
      service.priceLists.resolve({ ...base, date: "2026-02-29" })
    ).toThrow(TypeError);
    expect(() =>
      service.priceLists.resolve({ ...base, quantity: -1 as never })
    ).toThrow(TypeError);
    expect(() =>
      service.priceLists.resolve({ ...base, quantity: 1.5 as never })
    ).toThrow(TypeError);
    expect(() =>
      service.priceLists.resolve({
        ...base,
        accountDiscountRate: 10_001 as never,
      })
    ).toThrow(TypeError);
    expect(() =>
      service.priceLists.resolve({ ...base, accountDiscountRate: -1 as never })
    ).toThrow(TypeError);
    expect(() => service.priceLists.resolve(null as never)).toThrow(TypeError);
    expect(
      service.priceLists.resolve({ ...base, accountDiscountRate: null })
        .discountRates
    ).toEqual([]);
  });
});
