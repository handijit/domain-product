import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { asPct2, asPrice4, asQty4 } from "@handijitcom/decimal";

import {
  createProductService,
  migrateProductSchema,
  systemUnitId,
} from "../../lib/sqlite";
import type {
  ProductService,
  ProductServiceOptions,
  SubjectMover,
} from "../../lib/sqlite";
import { createEventLog } from "../../lib/testing";
import type { EventLog } from "../../lib/testing";

/** 10 November 2026, 12:00 in Istanbul. */
const NOW = Date.UTC(2026, 10, 10, 9, 0, 0);

/** Shorthands for the scaled types in tests. */
const q = asQty4;
const p = asPrice4;
const pct = asPct2;

/** The shipped unit of a symbol. */
const unit = systemUnitId;

/** A fresh database with data's and the card's tables. */
const openDb = (path = ":memory:"): DatabaseSync => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateProductSchema(db);
  return db;
};

type TestService = {
  db: DatabaseSync;
  data: DataContext;
  service: ProductService & SubjectMover;
  log: EventLog;
  /** Moves the clock. */
  advance: (milliseconds: number) => void;
};

/**
 * The card over a fresh database: the clock at `NOW` and one millisecond later at each read,
 * every event recorded (and refused where a test says so) by an event log.
 */
const openService = (
  options: Partial<Omit<ProductServiceOptions, "onEvent">> = {},
  { path, db: given }: { path?: string; db?: DatabaseSync } = {}
): TestService => {
  const db = given ?? openDb(path);
  let time = NOW;
  const data = createDataContext(db, { now: () => (time += 1) });
  const log = createEventLog();
  const service = createProductService(data, {
    companyRate: () => asPct2(2000),
    ...options,
    onEvent: log.onEvent,
  });
  return {
    db,
    data,
    service,
    log,
    advance: (milliseconds) => {
      time += milliseconds;
    },
  };
};

export { NOW, openDb, openService, p, pct, q, unit };
export type { TestService };
