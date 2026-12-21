import {
  createImportBatchStore,
  importBatchTableSql,
} from "@handijitcom/data/node";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { defineRecord, serviceRecordOps } from "@handijitcom/engine-kit";
import type {
  RecordDefinition,
  RecordServiceImportStep,
} from "@handijitcom/engine-kit";
import { expect } from "vitest";

import { PRODUCT_FIELDS } from "../../lib/index";
import { productRecord } from "../../lib/sqlite";
import type { ProductRecordOptions } from "../../lib/sqlite";
import { openService } from "./db";
import type { TestService } from "./db";

type Row = Record<string, unknown> & { id: string; version: number };
type Page = { rows: Row[]; total: number };
type Refusal = {
  code: string;
  message: string;
  reason: unknown;
  fields: string[];
};

const { on_hand, components, work_type, work_hours, group, ...CARD_FIELDS } =
  PRODUCT_FIELDS;

const permissions = { read: "catalog.read", write: "catalog.write" };

/** The product record as the service engine defines it, with its own two codes. */
const PRODUCT = defineRecord({
  id: "product",
  module: "catalog",
  class: "main",
  channel: "catalog.product",
  terms: { one: "product", many: "product.plural" },
  fields: {
    ...CARD_FIELDS,
    group,
    on_hand,
    oem_code: { kind: "code", label: "OEM / üretici parça no" },
    opening: { kind: "number", label: "Açılış stoğu", scale: "qty4", min: 0 },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "group" },
      { field: "on_hand", sortable: false },
      { field: "sale_price" },
      { field: "brand" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "group", label: "Grup", field: "group", kind: "ref" },
      { id: "active", label: "Etkin", field: "active", kind: "boolean" },
      { id: "critical", label: "Kritik", field: "active", kind: "boolean" },
    ],
  },
  import: { key: "code" },
  export: { columns: ["code", "name", "unit", "sale_price", "barcode"] },
  print: false,
  permissions,
});

/** Hizmetler: a service card with its price with VAT, its hours and its parts. */
const SERVICE = defineRecord({
  id: "service",
  module: "catalog",
  class: "main",
  channel: "catalog.service",
  terms: { one: "service", many: "service.plural" },
  fields: {
    code: PRODUCT_FIELDS.code,
    name: PRODUCT_FIELDS.name,
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Fiyat (KDV dahil)",
      required: true,
    },
    vat_rate: PRODUCT_FIELDS.vat_rate,
    description: PRODUCT_FIELDS.description,
    work_type,
    work_hours,
    components,
    is_package: { kind: "boolean", label: "Montaj paketi" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "sale_price" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: false,
  print: false,
  permissions,
});

/** A record's channels over a fresh file, as an engine serves them. */
const openRecord = (
  definition: RecordDefinition,
  options: ProductRecordOptions = {},
  opened: TestService = openService()
) => {
  const { data, db, service } = opened;
  const record = productRecord(data, service, options);
  db.exec(
    importBatchTableSql().replace("CREATE TABLE", "CREATE TABLE IF NOT EXISTS")
  );
  // The three calls the batch store makes of data's own connection.
  const batchDb = {
    all: (sql: string, ...params: SqlValue[]) => db.prepare(sql).all(...params),
    get: (sql: string, ...params: SqlValue[]) => db.prepare(sql).get(...params),
    run: (sql: string, ...params: SqlValue[]) => {
      const { changes, lastInsertRowid } = db.prepare(sql).run(...params);
      return { changes: Number(changes), lastId: Number(lastInsertRowid) };
    },
  };
  const ops = serviceRecordOps(definition, record, {
    track: (_label, work) => data.transaction(work),
    transaction: (work) => data.transaction(work),
    batches: createImportBatchStore<RecordServiceImportStep>(batchDb as never),
  });
  const call = <T>(action: string, input?: unknown): T =>
    ops[`${definition.channel as string}:${action}`]?.(input) as T;
  return {
    ...opened,
    record,
    call,
    list: (input: object = {}): Page => call<Page>("list", input),
    save: (input: object): Row => {
      const answer = call<{ ok: boolean; row: Row; message?: string }>(
        "save",
        input
      );
      expect(answer.ok, answer.message).toBe(true);
      return answer.row;
    },
    refused: (action: string, input: unknown): Refusal => {
      const answer = call<{
        ok: boolean;
        code: string;
        message: string;
        details: { reason?: unknown };
        fields: { field: string }[];
      }>(action, input);
      expect(answer.ok).toBe(false);
      return {
        code: answer.code,
        message: answer.message,
        reason: answer.details.reason,
        fields: answer.fields.map((issue) => issue.field),
      };
    },
  };
};

export { openRecord, PRODUCT, SERVICE };
export type { Row };
