import {
  isServiceError,
  ServiceError,
  toServiceFailure,
} from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  invalidFields,
  isProductError,
  reviveProductError,
  ProductError,
} from "../../lib";

describe("ProductError", () => {
  test("should be data's ServiceError with its name, code, fields and details", () => {
    const error = new ProductError("Ürün bulunamadı.", "NOT_FOUND", {
      fields: [{ field: "id", message: "Ürün bulunamadı." }],
      details: { id: "x" },
    });
    expect(error).toBeInstanceOf(ServiceError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ProductError");
    expect(error.code).toBe("NOT_FOUND");
    expect(error.message).toBe("Ürün bulunamadı.");
    expect(error.fields).toEqual([
      { field: "id", message: "Ürün bulunamadı." },
    ]);
    expect(error.details).toEqual({ id: "x" });
    expect(new ProductError("x", "CONFLICT").fields).toEqual([]);
  });
});

describe("isProductError", () => {
  test("should know an ProductError by its name, also one that crossed a process", () => {
    const error = new ProductError("Kodu yazın.", "INVALID");
    expect(isProductError(error)).toBe(true);
    expect(isServiceError(error, "ProductError")).toBe(true);
    const crossed = Object.assign(new Error("Kodu yazın."), {
      name: "ProductError",
      code: "INVALID",
      fields: [],
    });
    expect(isProductError(crossed)).toBe(true);
    expect(isProductError(new ServiceError("x", "INVALID"))).toBe(false);
    expect(isProductError(new Error("x"))).toBe(false);
    expect(isProductError(null)).toBe(false);
  });
});

describe("reviveProductError", () => {
  test("should rebuild the class from a failure as plain data", () => {
    const failure = toServiceFailure(
      new ProductError("Fiyat eksi olamaz.", "INVALID", {
        fields: [{ field: "price", message: "Fiyat eksi olamaz." }],
        details: { line: 2 },
      })
    );
    const revived = reviveProductError(failure);
    expect(revived).toBeInstanceOf(ProductError);
    expect(revived).toMatchObject({
      name: "ProductError",
      code: "INVALID",
      message: "Fiyat eksi olamaz.",
      fields: [{ field: "price", message: "Fiyat eksi olamaz." }],
      details: { line: 2 },
    });
  });
});

describe("invalidFields", () => {
  test("should refuse every field at once, with the first issue's sentence", () => {
    const error = invalidFields(
      [
        { field: "code", message: "Ürün kodunu yazın." },
        { field: "name", message: "Ürünün adını yazın." },
      ],
      "Ürün kaydedilemedi."
    );
    expect(error).toMatchObject({
      code: "INVALID",
      message: "Ürün kodunu yazın.",
    });
    expect(error.fields).toHaveLength(2);
    expect(invalidFields([], "Ürün kaydedilemedi.").message).toBe(
      "Ürün kaydedilemedi."
    );
  });
});
