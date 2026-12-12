import { describe, expect, it } from "vitest";

import type { ProductInput } from "../../lib";
import { productInput } from "../../lib/testing";
import { openService, p, pct } from "../support/db";

// The card's taxes and price terms: the bookkeeping engine's
// `catalog.product` fields, each left out keeping the card's own.

const issuesOf = (work: () => unknown): { field: string }[] => {
  try {
    work();
  } catch (error) {
    return (error as { fields: { field: string }[] }).fields;
  }
  throw new Error("expected a refusal");
};

describe("the card's taxes and price terms", () => {
  it("gives a new card the defaults: before VAT, TRY, stock kept, no ÖTV, no codes, no stopaj", () => {
    const { service } = openService();
    const id = service.products.save(productInput("P1"));
    expect(service.products.get(id)).toMatchObject({
      priceIncludesVat: false,
      currency: "TRY",
      trackStock: true,
      otv: null,
      withholdingCode: null,
      exemptionCode: null,
      withholdingTaxRate: null,
    });
  });

  it("keeps every term, and a save that leaves them out keeps them", () => {
    const { service } = openService();
    const id = service.products.save(
      productInput("AKARYAKIT", {
        vatRate: pct(0),
        priceIncludesVat: true,
        currency: "usd",
        trackStock: false,
        otv: { kind: "fixed", perUnit: p(25_000), code: "0071" },
        withholdingCode: " 612 ",
        exemptionCode: "350",
        withholdingTaxRate: pct(2000),
      })
    );
    const stored = service.products.get(id)!;
    expect(stored).toMatchObject({
      vatRate: 0,
      priceIncludesVat: true,
      currency: "USD",
      trackStock: false,
      otv: { kind: "fixed", perUnit: 25_000, code: "0071" },
      withholdingCode: "612",
      exemptionCode: "350",
      withholdingTaxRate: 2000,
    });
    // A caller from before 0.1.1 (the stock engine) sends none of them.
    const old: ProductInput = {
      ...productInput("AKARYAKIT"),
      id,
      name: "Mazot",
    };
    service.products.save(old);
    expect(service.products.get(id)).toMatchObject({
      name: "Mazot",
      priceIncludesVat: true,
      currency: "USD",
      trackStock: false,
      otv: { kind: "fixed", perUnit: 25_000 },
      withholdingCode: "612",
      exemptionCode: "350",
      withholdingTaxRate: 2000,
    });
    // The card read back saves as it is, and writes nothing.
    const again = service.products.get(id)!;
    service.products.save(again);
    expect(service.products.get(id)!.version).toBe(again.version);
  });

  it("clears with null or blank, and changes the ÖTV's kind whole", () => {
    const { service, db } = openService();
    const id = service.products.save(
      productInput("ALKOL", {
        otv: { kind: "fixed", perUnit: p(10_000), code: "0073" },
        withholdingCode: "601",
        exemptionCode: "301",
        withholdingTaxRate: pct(1000),
      })
    );
    service.products.save({
      ...service.products.get(id)!,
      otv: { kind: "percent", rate: pct(22_000), code: null },
    });
    expect(service.products.get(id)!.otv).toEqual({
      kind: "percent",
      rate: 22_000,
      code: null,
    });
    expect(
      db
        .prepare(
          "SELECT otv_kind, otv_rate, otv_per_unit, otv_code FROM product_product WHERE id = ?"
        )
        .get(id)
    ).toEqual({
      otv_kind: "percent",
      otv_rate: 22_000,
      otv_per_unit: null,
      otv_code: null,
    });
    service.products.save({
      ...service.products.get(id)!,
      otv: null,
      withholdingCode: "",
      exemptionCode: null,
      withholdingTaxRate: null,
    });
    expect(service.products.get(id)).toMatchObject({
      otv: null,
      withholdingCode: null,
      exemptionCode: null,
      withholdingTaxRate: null,
    });
  });

  it("takes the bounds: a 0 % and a 220 % ÖTV, 0 and %100 stopaj; refuses what is past them", () => {
    const { service } = openService();
    const zero = service.products.save(
      productInput("Z", {
        otv: { kind: "percent", rate: pct(0), code: "9077" },
        withholdingTaxRate: pct(0),
      })
    );
    expect(service.products.get(zero)).toMatchObject({
      otv: { kind: "percent", rate: 0 },
      withholdingTaxRate: 0,
    });
    const full = service.products.save(
      productInput("F", {
        otv: { kind: "percent", rate: pct(22_000), code: "9077" },
        withholdingTaxRate: pct(10_000),
      })
    );
    expect(service.products.get(full)).toMatchObject({
      otv: { rate: 22_000 },
      withholdingTaxRate: 10_000,
    });
    expect(
      issuesOf(() =>
        service.products.save(
          productInput("X", {
            currency: "TL",
            otv: { kind: "percent", rate: -1 as never, code: "71" },
            withholdingCode: "6012",
            exemptionCode: "3a1",
            withholdingTaxRate: 10_001 as never,
          })
        )
      ).map((issue) => issue.field)
    ).toEqual([
      "currency",
      "otv.rate",
      "otv.code",
      "withholdingCode",
      "exemptionCode",
      "withholdingTaxRate",
    ]);
    expect(
      issuesOf(() =>
        service.products.save(
          productInput("Y", {
            otv: { kind: "fixed", perUnit: 1.5 as never, code: null },
          })
        )
      ).map((issue) => issue.field)
    ).toEqual(["otv.perUnit"]);
  });

  it("keeps no stock for a service, and gives it back to goods", () => {
    const { service } = openService();
    expect(
      issuesOf(() =>
        service.products.save(
          productInput("S", { kind: "service", trackStock: true })
        )
      )
    ).toEqual([{ field: "trackStock", message: "Hizmet için stok tutulmaz." }]);
    const id = service.products.save(productInput("S", { kind: "service" }));
    expect(service.products.get(id)!.trackStock).toBe(false);
    service.products.save({ ...service.products.get(id)!, kind: "stock" });
    expect(service.products.get(id)!.trackStock).toBe(true);
    service.products.save({ ...service.products.get(id)!, trackStock: false });
    service.products.save({ ...service.products.get(id)!, kind: "consumable" });
    expect(service.products.get(id)!.trackStock).toBe(false);
  });

  it("refuses what is no value of its kind as a programmer's mistake", () => {
    const { service } = openService();
    expect(() =>
      service.products.save(productInput("T", { priceIncludesVat: 1 as never }))
    ).toThrow(TypeError);
    expect(() =>
      service.products.save(productInput("T", { trackStock: "yes" as never }))
    ).toThrow(TypeError);
    expect(() =>
      service.products.save(productInput("T", { otv: "0071" as never }))
    ).toThrow(TypeError);
    expect(() =>
      service.products.save(
        productInput("T", { otv: { kind: "maktu", code: null } as never })
      )
    ).toThrow(TypeError);
    expect(() =>
      service.products.save(productInput("T", { currency: 949 as never }))
    ).toThrow(TypeError);
  });

  it("reads an ÖTV whose kind and amount a sync merge split as none", () => {
    const { service, db } = openService();
    const id = service.products.save(
      productInput("M", { otv: { kind: "fixed", perUnit: p(5), code: null } })
    );
    db.prepare(
      "UPDATE product_product SET otv_kind = 'percent', otv_rate = NULL WHERE id = ?"
    ).run(id);
    expect(service.products.get(id)!.otv).toBeNull();
    db.prepare(
      "UPDATE product_product SET otv_kind = 'fixed', otv_per_unit = NULL WHERE id = ?"
    ).run(id);
    expect(service.products.get(id)!.otv).toBeNull();
    db.prepare(
      "UPDATE product_product SET kind = 'service', track_stock = 1 WHERE id = ?"
    ).run(id);
    expect(service.products.get(id)!.trackStock).toBe(false);
  });
});
