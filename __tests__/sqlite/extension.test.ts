import { describe, expect, it } from "vitest";

import { PRODUCT_CODE_KINDS } from "../../lib";
import { productInput } from "../../lib/testing";
import { openService } from "../support/db";

// The points motor §4.13 leaves to a sector package: its own product code kinds and serial
// formats, checked by the service against the built-in lists plus its additions.

describe("a sector package's code kinds and serial formats", () => {
  it("checks a code's kind and a card's serial format against the built-in lists plus its own", () => {
    const { service, db } = openService({
      codeKinds: ["vehicle_fit"],
      serialFormats: ["vin"],
    });
    const id = service.products.save(
      productInput("P1", {
        tracking: "serial",
        serialFormat: "vin",
        codes: [{ kind: "vehicle_fit", code: "FIAT-EGEA-2019" }],
      })
    );
    expect(service.products.get(id)).toMatchObject({
      serialFormat: "vin",
      codes: [{ kind: "vehicle_fit", code: "FIAT-EGEA-2019" }],
    });
    const codeId = service.codes.save({
      id: null,
      productId: id,
      kind: "vehicle_fit",
      code: "RENAULT-CLIO-2020",
    });
    expect(service.codes.find("RENAULT-CLIO-2020")).toMatchObject([
      { productId: id, kind: "vehicle_fit" },
    ]);
    expect(codeId).toMatch(/^[0-9a-f-]{36}$/);
    // The table keeps no closed list: the service is the check.
    const sqlOf = (table: string): string =>
      (
        db
          .prepare("SELECT sql FROM sqlite_master WHERE name = ?")
          .get(table) as { sql: string }
      ).sql;
    expect(sqlOf("product_product_code")).not.toMatch(/CHECK \(kind IN/);
    expect(sqlOf("product_product")).not.toMatch(/CHECK \(serial_format IN/);
  });

  it("refuses a kind or a format no list has, with or without additions", () => {
    const plain = openService().service;
    expect(() =>
      plain.products.save(productInput("P1", { serialFormat: "vin" }))
    ).toThrow(/serialFormat is one of free, imei/);
    expect(() =>
      plain.products.save(
        productInput("P2", { codes: [{ kind: "vehicle_fit", code: "X" }] })
      )
    ).toThrow(/code kind is one of oem/);
    const extended = openService({ codeKinds: ["vehicle_fit"] }).service;
    const id = extended.products.save(productInput("P3"));
    expect(() =>
      extended.codes.save({
        id: null,
        productId: id,
        kind: "chassis",
        code: "X",
      })
    ).toThrow(
      new RegExp(
        `kind is one of ${[...PRODUCT_CODE_KINDS, "vehicle_fit"].join(", ")}`
      )
    );
  });

  it("refuses additions that are not names, repeat one, or are no list", () => {
    expect(() => openService({ codeKinds: ["Araç"] })).toThrow(TypeError);
    expect(() => openService({ codeKinds: [""] })).toThrow(TypeError);
    expect(() => openService({ codeKinds: ["x".repeat(41)] })).toThrow(
      TypeError
    );
    expect(() => openService({ codeKinds: [1 as never] })).toThrow(TypeError);
    expect(() => openService({ codeKinds: ["oem"] })).toThrow(/twice/);
    expect(() => openService({ serialFormats: ["vin", "vin"] })).toThrow(
      /twice/
    );
    expect(() => openService({ serialFormats: "vin" as never })).toThrow(
      /must be a list/
    );
  });
});
