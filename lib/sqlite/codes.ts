import { uniqueKey } from "@handijitcom/data";

import { ACCOUNT_TYPE } from "@handijitcom/domain-product";
import type {
  AccountId,
  ProductCodeId,
  ProductCodeKind,
  ProductCodeRecord,
  ProductCodeSaveInput,
  ProductId,
} from "@handijitcom/domain-product";

import type { Internals } from "./context";
import type { ProductSearch } from "./search";

/** A product's codes one by one (OEM, equivalent, manufacturer, supplier, old). */
type CodesPart = {
  /** A live card's codes, in the order they were added; empty when the card is gone. */
  readonly list: (productId: ProductId) => ProductCodeRecord[];
  /**
   * Adds (`id: null`) or changes one code of a card and indexes the card again; the card's other
   * codes stay. Answers the code's id.
   */
  readonly save: (input: ProductCodeSaveInput) => ProductCodeId;
  /** Removes one code and indexes its card again. */
  readonly remove: (codeId: ProductCodeId, version?: number) => void;
};

type CodeRow = {
  id: string;
  version: number;
  product_id: string;
  kind: ProductCodeKind;
  code: string;
  note: string;
  account_id: string | null;
};

const text = (value: unknown, field: string): string => {
  if (typeof value !== "string")
    throw new TypeError(`codes.save: ${field} must be a string`);
  return value.trim();
};

const createCodes = (x: Internals, search: ProductSearch): CodesPart => {
  const { texts, stores } = x;

  const list = (productId: ProductId): ProductCodeRecord[] =>
    x
      .all<CodeRow>(
        `SELECT c.id, c.version, c.product_id, c.kind, c.code, c.note, c.account_id
         FROM product_product_code c JOIN product_product p ON p.id = c.product_id AND p.deleted_at IS NULL
         WHERE c.product_id = ? AND c.deleted_at IS NULL ORDER BY c.created_at, c.id`,
        productId
      )
      .map((row) => ({
        id: row.id,
        version: row.version,
        productId: row.product_id,
        kind: row.kind,
        code: row.code,
        note: row.note,
        accountId: row.account_id,
      }));

  const save = (input: ProductCodeSaveInput): ProductCodeId =>
    x.data.transaction(() => {
      if (!(x.codeKinds as readonly unknown[]).includes(input.kind))
        throw new TypeError(
          `codes.save: kind is one of ${x.codeKinds.join(", ")}, received ${String(input.kind)}`
        );
      const code = text(input.code, "code");
      const note = input.note === undefined ? "" : text(input.note, "note");
      const accountId: AccountId | null = input.accountId ?? null;
      if (code === "") x.fail("INVALID", texts.codes.required, "code");
      if (
        x.get(
          "SELECT 1 AS live FROM product_product WHERE id = ? AND deleted_at IS NULL",
          input.productId
        ) === undefined
      )
        x.fail("NOT_FOUND", texts.products.notFound);
      const values = {
        kind: input.kind,
        code,
        code_key: uniqueKey(code),
        note,
        account_type: accountId === null ? null : ACCOUNT_TYPE,
        account_id: accountId,
      };
      let id: ProductCodeId;
      if (input.id === null) {
        id = stores.productCode.insert({
          ...values,
          product_id: input.productId,
        }).id as ProductCodeId;
      } else {
        const row = stores.productCode.get(input.id);
        if (row === undefined || row.product_id !== input.productId)
          return x.fail("NOT_FOUND", texts.codes.notFound);
        stores.productCode.update(
          input.id,
          x.versionOf(row, input.version),
          values
        );
        id = input.id;
      }
      x.touch(input.productId);
      search.index(input.productId);
      return id;
    });

  const remove = (codeId: ProductCodeId, version?: number): void =>
    x.data.transaction(() => {
      const row = stores.productCode.get(codeId);
      if (row === undefined) return x.fail("NOT_FOUND", texts.codes.notFound);
      stores.productCode.remove(codeId, x.versionOf(row, version));
      x.touch(row.product_id as string);
      search.index(row.product_id as ProductId);
    });

  return { list, save, remove };
};

export { createCodes };
export type { CodesPart };
