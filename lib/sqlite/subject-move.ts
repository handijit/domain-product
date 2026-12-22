import type { Internals } from "./context";
import { PRODUCT_TABLES } from "./tables";

/** What a move did. */
type SubjectMove = {
  /** References moved to the record that stays. */
  readonly moved: number;
  /** Supplier item matches removed (soft delete): the supplier that stays already says what that code is. */
  readonly merged: number;
};

/** The service's face for merged records. */
type SubjectMover = {
  /**
   * Moves everything this module keeps about one record to another, when the two became one. Call
   * it inside the merge: from domain-party's `onContactMerge` with `party.contact`, from
   * `onAccountMerge` with `party.account`. Each moved row is journaled and keeps its version, as
   * data's `mergeRecords` does.
   */
  readonly moveSubject: (
    type: string,
    fromId: string,
    toId: string,
    reason?: string | null
  ) => SubjectMove;
};

/** Every `<role>_type` + `<role>_id` pair, from the tables' declarations. */
const REFERENCES = Object.values(PRODUCT_TABLES).flatMap((table) =>
  Object.keys(table.columns).flatMap((column) => {
    const typeColumn = column.replace(/_id$/, "_type");
    return typeColumn !== column && typeColumn in table.columns
      ? [{ table: table.name, column, named: typeColumn }]
      : [];
  })
);

const createSubjectMover = (x: Internals): SubjectMover => ({
  moveSubject: (type, fromId, toId, reason = null) =>
    x.data.transaction(() => {
      if (fromId === toId)
        throw new TypeError("moveSubject: a record cannot be moved to itself");
      const rewrite = (
        table: string,
        id: string,
        column: string,
        from: string,
        to: string
      ): void => {
        x.data.db
          .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`)
          .run(to, id);
        x.data.journal.append({
          table,
          rowId: id,
          op: "update",
          version: null,
          changes: { [column]: [from, to] },
          reason,
        });
      };
      const twins = x.all<{ id: string; version: number }>(
        `SELECT g.id, g.version FROM product_supplier_item g JOIN product_supplier_item k
           ON k.kind = g.kind AND k.code_key = g.code_key AND k.supplier_type = g.supplier_type
           AND k.supplier_id = ? AND k.deleted_at IS NULL
         WHERE g.supplier_type = ? AND g.supplier_id = ? AND g.deleted_at IS NULL`,
        toId,
        type,
        fromId
      );
      for (const { id, version } of twins)
        x.stores.supplierItem.remove(id, version, { reason });
      const merged = twins.length;
      let moved = 0;
      for (const { table, column, named } of REFERENCES) {
        const rows = x.data.db
          .prepare(
            `SELECT id FROM ${table} WHERE ${column} = ? AND ${named} = ?`
          )
          .all(fromId, type) as { id: string }[];
        for (const { id } of rows) rewrite(table, id, column, fromId, toId);
        moved += rows.length;
      }
      return { moved, merged };
    }),
});

export { createSubjectMover };
export type { SubjectMove, SubjectMover };
