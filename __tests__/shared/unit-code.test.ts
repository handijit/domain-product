import { describe, expect, test } from "vitest";

import { unitCodeOf } from "../../lib";

describe("unitCodeOf", () => {
  test("is GİB's code of a measured unit, and pieces for what its list does not have", () => {
    expect(["kg", " KG ", "m²", "Çift", "takım"].map(unitCodeOf)).toEqual([
      "KGM",
      "KGM",
      "MTK",
      "PR",
      "SET",
    ]);
    expect(["adet", "kutu", "koli", "paket", "varil"].map(unitCodeOf)).toEqual(
      Array.from({ length: 5 }, () => "C62")
    );
  });
});
