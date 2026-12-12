import { describe, expect, test } from "vitest";

import { ean13CheckDigit, internalEan13, isValidEan13 } from "../../lib";

describe("ean13CheckDigit", () => {
  test("should weigh the digits 1 and 3 in turn and complete the sum to a ten", () => {
    expect(ean13CheckDigit("869000000001")).toBe(2);
    expect(ean13CheckDigit("400638133393")).toBe(1);
    expect(ean13CheckDigit("000000000000")).toBe(0);
    expect(ean13CheckDigit("290000000004")).toBe(9);
  });

  test("should refuse anything but twelve digits", () => {
    for (const twelve of [
      "",
      "86900000000",
      "8690000000011",
      "86900000000a",
      " 869000000001",
    ])
      expect(() => ean13CheckDigit(twelve)).toThrow(TypeError);
    expect(() => ean13CheckDigit(869000000001 as never)).toThrow(
      /expected 12 digits, received 869000000001/
    );
  });
});

describe("isValidEan13", () => {
  test("should accept thirteen digits whose last one checks the others", () => {
    expect(isValidEan13("8690000000012")).toBe(true);
    expect(isValidEan13("4006381333931")).toBe(true);
  });

  test("should refuse a wrong check digit, another length, letters and anything not a string", () => {
    for (const code of [
      "8690000000011",
      "869000000001",
      "86900000000111",
      "869000000001a",
      "",
    ])
      expect(isValidEan13(code)).toBe(false);
    expect(isValidEan13(8690000000012 as never)).toBe(false);
    expect(isValidEan13(null as never)).toBe(false);
  });
});

describe("internalEan13", () => {
  test("should pad the value after the prefix and add its check digit", () => {
    expect(internalEan13("2900000", 1)).toBe("2900000000018");
    expect(internalEan13("2900000", 4)).toBe("2900000000049");
    expect(internalEan13("2", 0)).toBe("2000000000008");
    expect(internalEan13("2", 99_999_999_999)).toBe("2999999999991");
    expect(isValidEan13(internalEan13("2100", 12_345))).toBe(true);
  });

  test("should refuse a prefix that is not 1 to 11 digits", () => {
    for (const prefix of ["", "29a", "290000000000", " 2"])
      expect(() => internalEan13(prefix, 1)).toThrow(TypeError);
    expect(() => internalEan13(2900 as never, 1)).toThrow(
      /the prefix is 1 to 11 digits/
    );
  });

  test("should refuse a value that is not a whole number from 0 or does not fit", () => {
    for (const value of [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      100_000,
    ])
      expect(() => internalEan13("2900000", value)).toThrow(RangeError);
  });
});
