import { describe, expect, it } from "vitest";

import { productInput } from "../../lib/testing";
import { openService } from "../support/db";

// 2.3.0 (program-docs ux/oto-servis.md §1.11 Hizmetler): a service card's kind of work, its hours and
// the parts it brings along.

const issuesOf = (
  work: () => unknown
): { field: string; message: string }[] => {
  try {
    work();
  } catch (error) {
    return (error as { fields: { field: string; message: string }[] }).fields;
  }
  throw new Error("expected a refusal");
};

describe("a service's kind of work, hours and parts", () => {
  it("keeps them, keeps them when left out, changes and clears them", () => {
    const { service } = openService();
    const oil = service.products.save(productInput("YAG"));
    const filter = service.products.save(productInput("FLT"));
    const id = service.products.save(
      productInput("BKM", {
        kind: "service",
        workType: " BAKIM ",
        workHours: 2,
        components: [
          { productId: oil, quantity: 40_000 },
          { productId: filter, quantity: 10_000 },
        ],
      })
    );
    const card = service.products.get(id);
    expect(card).toMatchObject({
      workType: "BAKIM",
      workHours: 2,
      components: [
        { productId: oil, quantity: 40_000 },
        { productId: filter, quantity: 10_000 },
      ],
    });
    // A save that leaves them out keeps them.
    const { workType, workHours, components, ...rest } = card as NonNullable<
      typeof card
    >;
    void workType;
    void workHours;
    void components;
    service.products.save({
      ...rest,
      name: "Bakım",
      baseUnitId: rest.baseUnitId,
    });
    expect(service.products.get(id)).toMatchObject({
      name: "Bakım",
      workType: "BAKIM",
      workHours: 2,
      components: [{ productId: oil }, { productId: filter }],
    });
    // Saved back as they are: nothing of them moves.
    const same = service.products.get(id) as NonNullable<typeof card>;
    service.products.save(same);
    expect(service.products.get(id)?.components).toEqual(same.components);
    // Reordered, one changed, one gone; blank work type and null hours clear them.
    const again = service.products.get(id) as NonNullable<typeof card>;
    service.products.save({
      ...again,
      workType: "  ",
      workHours: null,
      components: [{ productId: filter, quantity: 20_000 }],
    });
    expect(service.products.get(id)).toMatchObject({
      workType: null,
      workHours: null,
      components: [{ productId: filter, quantity: 20_000 }],
    });
    const last = service.products.get(id) as NonNullable<typeof card>;
    service.products.save({ ...last, components: [] });
    expect(service.products.get(id)?.components).toEqual([]);
  });

  it("refuses bad hours, a long kind of work and parts that cannot be one", () => {
    const { service } = openService();
    const labour = service.products.save(
      productInput("ISC", { kind: "labor" })
    );
    const part = service.products.save(productInput("PRC"));
    const removed = service.products.save(productInput("SIL"));
    service.products.remove([removed]);
    expect(
      issuesOf(() =>
        service.products.save(
          productInput("BKM", {
            kind: "service",
            workType: "x".repeat(65),
            workHours: 0,
            components: [
              { productId: labour, quantity: 10_000 },
              { productId: part, quantity: 0 },
              { productId: part, quantity: 10_000 },
              { productId: removed, quantity: 10_000 },
            ],
          })
        )
      ).map((issue) => issue.field)
    ).toEqual([
      "workType",
      "workHours",
      `components.${labour}`,
      `components.${part}`,
      `components.${part}`,
      `components.${removed}`,
    ]);
    expect(
      issuesOf(() =>
        service.products.save(productInput("X", { workHours: 1.5 }))
      )
    ).toEqual([
      {
        field: "workHours",
        message: "Süre 1 ile 999 arasında tam saat olmalı.",
      },
    ]);
    const self = service.products.save(
      productInput("KND", { kind: "service" })
    );
    const card = service.products.get(self) as NonNullable<
      ReturnType<typeof service.products.get>
    >;
    expect(
      issuesOf(() =>
        service.products.save({
          ...card,
          components: [{ productId: self, quantity: 10_000 }],
        })
      ).map((issue) => issue.message)
    ).toEqual(["Bir kart kendi parçası olamaz."]);
    expect(() =>
      service.products.save(productInput("Y", { workType: 5 as never }))
    ).toThrow(TypeError);
  });
});
