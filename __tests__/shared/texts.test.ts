import { describe, expect, test } from "vitest";

import { fillText, mergeProductTexts, PRODUCT_TEXTS } from "../../lib";

describe("mergeProductTexts", () => {
  test("should give the Turkish sentences when nothing is replaced", () => {
    expect(mergeProductTexts()).toEqual(PRODUCT_TEXTS);
    expect(mergeProductTexts({})).toEqual(PRODUCT_TEXTS);
    expect(mergeProductTexts().units.nameRequired).toBe("Birimin adını yazın.");
  });

  test("should replace only the sentences a program gives, group by group", () => {
    const texts = mergeProductTexts({
      units: { nameRequired: "Name the unit." },
      priceLists: { notFound: "No such list." },
    });
    expect(texts.units.nameRequired).toBe("Name the unit.");
    expect(texts.units.symbolRequired).toBe(PRODUCT_TEXTS.units.symbolRequired);
    expect(texts.priceLists.notFound).toBe("No such list.");
    expect(texts.groups).toEqual(PRODUCT_TEXTS.groups);
    // The shipped sentences stay as they are.
    expect(PRODUCT_TEXTS.units.nameRequired).toBe("Birimin adını yazın.");
  });
});

describe("fillText", () => {
  test("should fill every mark that has a value and keep the others", () => {
    expect(fillText("{sku} stok kodu iki kez yazılmış.", { sku: "A-1" })).toBe(
      "A-1 stok kodu iki kez yazılmış."
    );
    expect(fillText("{code} ve {code}: {name}", { code: 7 })).toBe(
      "7 ve 7: {name}"
    );
    expect(fillText("{max} en çok", { max: 0 })).toBe("0 en çok");
    expect(fillText("{none}")).toBe("{none}");
    expect(fillText("işaretsiz", { x: "y" })).toBe("işaretsiz");
  });
});
