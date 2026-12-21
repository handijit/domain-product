import { describe, expect, it } from "vitest";

import { replaceFirstCode } from "../../lib/index";

const codes = [
  { kind: "oem", code: "A", note: "ilk" },
  { kind: "old", code: "Z" },
  { kind: "oem", code: "B" },
];

describe("replaceFirstCode", () => {
  it("leaves the list as it is for the same code and for none of none", () => {
    expect(replaceFirstCode(codes, "oem", " A ")).toBe(codes);
    expect(replaceFirstCode(codes, "equivalent", " ")).toBe(codes);
  });

  it("replaces, removes and adds the first of the kind only", () => {
    expect(replaceFirstCode(codes, "oem", "C")).toEqual([
      { kind: "oem", code: "C", replaces: "A" },
      codes[1],
      codes[2],
    ]);
    expect(replaceFirstCode(codes, "oem", "")).toEqual([codes[1], codes[2]]);
    expect(replaceFirstCode(codes, "equivalent", "E")).toEqual([
      ...codes,
      { kind: "equivalent", code: "E" },
    ]);
  });
});
