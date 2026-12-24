import { buildTree, uniqueKey } from "@handijitcom/data";
import type { TreeNode } from "@handijitcom/data";
import { createTree } from "@handijitcom/data/sqlite";
import type { Pct2 } from "@handijitcom/decimal";
import { sortKeyTr } from "@handijitcom/tr";

import {
  fillText,
  isProductError,
  MAX_UNIT_DECIMALS,
  UNIT_KINDS,
  ProductError,
  variantLabel,
} from "@handijitcom/domain-product";
import type {
  Axis,
  AxisId,
  AxisInput,
  AxisValueId,
  AxisValueInput,
  Group,
  GroupId,
  GroupInput,
  ProductId,
  Unit,
  UnitId,
  UnitInput,
  UnitKind,
  VariantId,
} from "@handijitcom/domain-product";

import { bool, codeOf, parseValues, rateOf } from "./context";
import type { Internals } from "./context";
import type { ProductSearch } from "./search";

const text = (value: unknown, caller: string, field: string): string => {
  if (typeof value !== "string")
    throw new TypeError(`${caller}: ${field} must be a string`);
  return value.trim();
};

// ------------------------------------------------------------------------------------ units ---

type UnitRow = {
  id: string;
  version: number;
  name: string;
  symbol: string;
  kind: UnitKind;
  decimals: number;
  is_system: number;
  usage: number;
};

/** Units of measure. */
type UnitsPart = {
  /** Live units: the shipped ones first, in shipping order, then the user's. */
  readonly list: () => Unit[];
  /** Adds (`id: null`) or changes a unit; answers its id. */
  readonly save: (input: UnitInput) => UnitId;
  /** Removes a user's unit no card uses, with the unit codes remembered for it. */
  readonly remove: (unitId: UnitId) => void;
};

const createUnits = (x: Internals): UnitsPart => {
  const { texts, stores } = x;
  const t = texts.units;

  const list = (): Unit[] =>
    x
      .all<UnitRow>(
        `SELECT u.id, u.version, u.name, u.symbol, u.kind, u.decimals, u.is_system,
                (SELECT COUNT(*) FROM product_product p WHERE p.base_unit_id = u.id AND p.deleted_at IS NULL)
              + (SELECT COUNT(*) FROM product_product_unit pu WHERE pu.unit_id = u.id AND pu.deleted_at IS NULL) AS usage
         FROM product_unit u WHERE u.deleted_at IS NULL
         ORDER BY u.is_system DESC, u.sort, u.created_at, u.id`
      )
      .map((row) => ({
        id: row.id,
        version: row.version,
        name: row.name,
        symbol: row.symbol,
        kind: row.kind,
        decimals: row.decimals,
        isSystem: bool(row.is_system),
        usage: row.usage,
      }));

  const save = (input: UnitInput): UnitId =>
    x.data.transaction(() => {
      const name = text(input.name, "units.save", "name");
      const symbol = text(input.symbol, "units.save", "symbol");
      if (!(UNIT_KINDS as readonly string[]).includes(input.kind))
        throw new TypeError(
          `units.save: kind is one of ${UNIT_KINDS.join(", ")}, received ${String(input.kind)}`
        );
      if (
        !Number.isInteger(input.decimals) ||
        input.decimals < 0 ||
        input.decimals > MAX_UNIT_DECIMALS
      )
        throw new TypeError(
          `units.save: decimals is a whole number from 0 to ${String(MAX_UNIT_DECIMALS)}`
        );
      if (name === "") x.fail("INVALID", t.nameRequired, "name");
      if (symbol === "") x.fail("INVALID", t.symbolRequired, "symbol");
      const key = uniqueKey(symbol);
      const owner = x.get<{ id: string }>(
        "SELECT id FROM product_unit WHERE symbol_key = ? AND deleted_at IS NULL",
        key
      );
      if (owner !== undefined && owner.id !== input.id)
        x.fail("INVALID", t.symbolTaken, "symbol");
      const values = {
        name,
        symbol,
        symbol_key: key,
        kind: input.kind,
        decimals: input.decimals,
      };
      if (input.id === null) {
        return stores.unit.insert({ ...values, is_system: false, sort: 0 })
          .id as UnitId;
      }
      const row = stores.unit.get(input.id);
      if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
      // The program's own units keep their kind and symbol: imports, labels and the phone find
      // the piece unit (Adet) and the others by them. Their name and decimals may change.
      if (row.is_system === 1) {
        if (row.symbol !== symbol)
          throw new ProductError(t.systemSymbol, "INVALID", {
            fields: [{ field: "symbol", message: t.systemSymbolField }],
          });
        if (row.kind !== input.kind)
          throw new ProductError(t.systemKind, "INVALID", {
            fields: [{ field: "kind", message: t.systemKindField }],
          });
      }
      stores.unit.update(input.id, x.versionOf(row, input.version), values);
      return input.id;
    });

  const remove = (unitId: UnitId): void =>
    x.data.transaction(() => {
      const unit = list().find((item) => item.id === unitId);
      if (unit === undefined) return x.fail("NOT_FOUND", t.notFound);
      if (unit.isSystem) x.fail("CONFLICT", t.systemRemove);
      if (unit.usage > 0) x.fail("CONFLICT", t.inUse);
      for (const alias of stores.unitAlias.list({
        where: "unit_id = ?",
        params: [unitId],
      }))
        stores.unitAlias.remove(alias.id as string, alias.version as number);
      stores.unit.remove(unitId, unit.version);
    });

  return { list, save, remove };
};

// ----------------------------------------------------------------------------------- groups ---

type GroupRow = {
  id: string;
  version: number;
  parent_id: string | null;
  name: string;
  code: string | null;
  vat_rate: number | null;
  purchase_vat_rate: number | null;
  exemption_code: string | null;
  product_count: number;
};

/** A group with the groups under it (`groups.tree`). */
type GroupNode = TreeNode<Group>;

/** The product group tree. */
type GroupsPart = {
  /** Live groups with their paths, in Turkish order of the path (`sortKeyTr`). */
  readonly list: () => Group[];
  /**
   * Live groups as a tree: the top groups and, under each, its children, siblings in Turkish
   * order of their names (`name_sort`). A group whose parent is gone, or a cycle a merge of two
   * files made, comes up as a top group: nothing is dropped.
   */
  readonly tree: () => GroupNode[];
  /**
   * Adds or changes a group. A parent at or below the group itself, or a missing one, is
   * refused with `INVALID` on `parentId`.
   */
  readonly save: (input: GroupInput) => GroupId;
  /** Moves a group under another one (null: to the top), keeping its name and code. */
  readonly move: (
    groupId: GroupId,
    parentId: GroupId | null,
    version?: number
  ) => void;
  /** Removes a group; its products and sub-groups move up one level. */
  readonly remove: (groupId: GroupId) => void;
};

const createGroups = (x: Internals): GroupsPart => {
  const { texts, stores } = x;
  const t = texts.groups;
  const shape = createTree(x.db, {
    table: "product_group",
    cycleText: t.cycle,
  });

  const rows = (): GroupRow[] =>
    x.all<GroupRow>(
      `SELECT g.id, g.version, g.parent_id, g.name, g.code, g.vat_rate, g.purchase_vat_rate, g.exemption_code,
              (SELECT COUNT(*) FROM product_product p WHERE p.group_id = g.id AND p.deleted_at IS NULL) AS product_count
       FROM product_group g WHERE g.deleted_at IS NULL ORDER BY g.name_sort, g.id`
    );

  const groupsOf = (found: readonly GroupRow[]): Group[] => {
    const byId = new Map(found.map((row) => [row.id, row]));
    const pathOf = (row: GroupRow): string => {
      const names = [row.name];
      const seen = new Set([row.id]);
      let parent = row.parent_id === null ? undefined : byId.get(row.parent_id);
      while (parent !== undefined && !seen.has(parent.id)) {
        seen.add(parent.id);
        names.unshift(parent.name);
        parent =
          parent.parent_id === null ? undefined : byId.get(parent.parent_id);
      }
      return names.join(t.separator);
    };
    return found.map((row) => ({
      id: row.id,
      version: row.version,
      parentId: row.parent_id,
      name: row.name,
      code: row.code,
      vatRate: row.vat_rate as Pct2 | null,
      purchaseVatRate: row.purchase_vat_rate as Pct2 | null,
      exemptionCode: row.exemption_code,
      path: pathOf(row),
      productCount: row.product_count,
    }));
  };

  // The path's sort key orders as the names' keys do (`name_sort`, the tree's and the product
  // list's order); ids are unique, so two groups of one path keep one order on every read.
  const list = (): Group[] =>
    groupsOf(rows())
      .map((group) => ({
        group,
        key: `${sortKeyTr(group.path)}\u0000${group.id}`,
      }))
      .sort((a, b) => Number(a.key > b.key) - Number(a.key < b.key))
      .map(({ group }) => group);

  const tree = (): GroupNode[] =>
    buildTree(groupsOf(rows()), {
      id: (group) => group.id,
      parent: (group) => group.parentId,
    });

  /** A parent that must exist, and must not be the group or one below it. */
  const checkParent = (groupId: GroupId | null, parentId: GroupId | null) => {
    if (parentId === null) return;
    if (stores.group.get(parentId) === undefined)
      x.fail("INVALID", t.parentMissing, "parentId");
    if (groupId !== null && shape.wouldCycle(groupId, parentId))
      x.fail("INVALID", t.cycle, "parentId");
  };

  const save = (input: GroupInput): GroupId =>
    x.data.transaction(() => {
      const name = text(input.name, "groups.save", "name");
      if (name === "") x.fail("INVALID", t.nameRequired, "name");
      const code =
        input.code === undefined || input.code === null
          ? null
          : text(input.code, "groups.save", "code") || null;
      checkParent(input.id, input.parentId);
      const vatRate = rateOf(input.vatRate);
      const purchaseVatRate = rateOf(input.purchaseVatRate);
      const exemptionCode = codeOf(input.exemptionCode, 3, "exemptionCode");
      if (vatRate === false) x.fail("INVALID", t.vatInvalid, "vatRate");
      if (purchaseVatRate === false)
        x.fail("INVALID", t.vatInvalid, "purchaseVatRate");
      if (exemptionCode === false)
        x.fail("INVALID", t.exemptionInvalid, "exemptionCode");
      const values = {
        parent_id: input.parentId,
        name,
        name_sort: sortKeyTr(name),
        code,
        ...(vatRate === undefined ? {} : { vat_rate: vatRate }),
        ...(purchaseVatRate === undefined
          ? {}
          : { purchase_vat_rate: purchaseVatRate }),
        ...(exemptionCode === undefined
          ? {}
          : { exemption_code: exemptionCode }),
      };
      if (input.id === null)
        return stores.group.insert({ ...values, sort: 0 }).id as GroupId;
      const row = stores.group.get(input.id);
      if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
      stores.group.update(input.id, x.versionOf(row, input.version), values);
      return input.id;
    });

  const move = (
    groupId: GroupId,
    parentId: GroupId | null,
    version?: number
  ): void =>
    x.data.transaction(() => {
      const row = stores.group.get(groupId);
      if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
      checkParent(groupId, parentId);
      stores.group.update(groupId, x.versionOf(row, version), {
        parent_id: parentId,
      });
    });

  /**
   * Removes a group: its products and sub-groups move up one level, nothing is lost with it. The
   * rate it gave stays with them: what had none of its own keeps selling at the same VAT.
   */
  const remove = (groupId: GroupId): void =>
    x.data.transaction(() => {
      const group = stores.group.get(groupId);
      if (group === undefined) return x.fail("NOT_FOUND", t.notFound);
      const issues = x.collect("id", (refuse) => {
        x.emit({ type: "product.group.removing", groupId, refuse });
      });
      if (issues.length > 0)
        x.fail("CONFLICT", (issues[0] as { message: string }).message);
      const parent = group.parent_id as string | null;
      for (const product of stores.product.list({
        where: "group_id = ?",
        params: [groupId],
      }))
        stores.product.update(product.id as string, product.version as number, {
          group_id: parent,
          ...(product.vat_rate === null && group.vat_rate !== null
            ? {
                vat_rate: group.vat_rate as number,
                exemption_code:
                  product.exemption_code ??
                  (group.vat_rate === 0 ? group.exemption_code : null),
              }
            : {}),
        });
      for (const child of stores.group.list({
        where: "parent_id = ?",
        params: [groupId],
      }))
        stores.group.update(child.id as string, child.version as number, {
          parent_id: parent,
          ...(child.vat_rate === null
            ? {
                vat_rate: group.vat_rate as number | null,
                purchase_vat_rate:
                  child.purchase_vat_rate ?? group.purchase_vat_rate,
                exemption_code: child.exemption_code ?? group.exemption_code,
              }
            : {}),
        });
      stores.group.remove(groupId, group.version as number);
    });

  return { list, tree, save, move, remove };
};

// ------------------------------------------------------------------------------------- axes ---

type ValueRow = {
  id: string;
  version: number;
  axis_id: string;
  value: string;
  value_key: string;
  short_code: string;
};

/** Variant axes and their values. */
type AxesPart = {
  /** Live axes in order, each with its live values in order. */
  readonly list: () => Axis[];
  /** Adds or changes an axis with its full list of values; relabels the variants using it. */
  readonly save: (input: AxisInput) => AxisId;
  /**
   * Adds (`id: null`, at the end) or changes one value of an axis, with the same checks as
   * `save`; the variants using a renamed value take their labels again. Answers the value's id.
   */
  readonly saveValue: (axisId: AxisId, input: AxisValueInput) => AxisValueId;
  /** The variants of the products using the axis take their labels again; answers those products. */
  readonly relabel: (axisId: AxisId) => ProductId[];
};

const createAxes = (x: Internals, search: ProductSearch): AxesPart => {
  const { texts, stores } = x;
  const t = texts.axes;

  const list = (): Axis[] => {
    const values = x.all<ValueRow>(
      `SELECT id, version, axis_id, value, value_key, short_code FROM product_axis_value
       WHERE deleted_at IS NULL ORDER BY sort, created_at, id`
    );
    return x
      .all<{ id: string; version: number; name: string }>(
        "SELECT id, version, name FROM product_axis WHERE deleted_at IS NULL ORDER BY sort, created_at, id"
      )
      .map((axis) => ({
        id: axis.id,
        version: axis.version,
        name: axis.name,
        values: values
          .filter((value) => value.axis_id === axis.id)
          .map((value) => ({
            id: value.id,
            version: value.version,
            value: value.value,
            shortCode: value.short_code,
          })),
      }));
  };

  /**
   * After an axis's values changed: every live variant of the products using it takes its
   * label again from the values, and the products are indexed again. Answers those products.
   */
  const relabel = (axisId: AxisId): ProductId[] =>
    x.data.transaction(() => {
      const axes = list();
      const products = x
        .all<{ product_id: string }>(
          `SELECT DISTINCT pa.product_id FROM product_product_axis pa
           JOIN product_product p ON p.id = pa.product_id AND p.deleted_at IS NULL
           WHERE pa.axis_id = ? AND pa.deleted_at IS NULL ORDER BY pa.product_id`,
          axisId
        )
        .map((row) => row.product_id);
      for (const productId of products) {
        const order = x
          .all<{ axis_id: string }>(
            `SELECT axis_id FROM product_product_axis WHERE product_id = ? AND deleted_at IS NULL
             ORDER BY sort, created_at, id`,
            productId
          )
          .map((row) => row.axis_id);
        const changed: VariantId[] = [];
        for (const variant of stores.variant.list({
          where: "product_id = ?",
          params: [productId],
        })) {
          const label = variantLabel(
            parseValues(variant.axis_values as string),
            order,
            axes,
            t.labelSeparator
          );
          if (label !== variant.label) {
            stores.variant.update(
              variant.id as string,
              variant.version as number,
              { label }
            );
            changed.push(variant.id as VariantId);
          }
        }
        search.index(productId);
        for (const variantId of changed)
          x.emit({
            type: "product.variant.saved",
            productId: productId as ProductId,
            variantId,
            isNew: false,
          });
      }
      return products;
    });

  const save = (input: AxisInput): AxisId =>
    x.data.transaction(() => {
      const name = text(input.name, "axes.save", "name");
      if (name === "") x.fail("INVALID", t.nameRequired, "name");
      const nameKey = uniqueKey(name);
      const owner = x.get<{ id: string }>(
        "SELECT id FROM product_axis WHERE name_key = ? AND deleted_at IS NULL",
        nameKey
      );
      if (owner !== undefined && owner.id !== input.id)
        x.fail("INVALID", t.nameTaken, "name");
      const values = input.values.map((value, index) => ({
        id: value.id,
        value: text(value.value, "axes.save", `values.${String(index)}.value`),
        shortCode:
          value.shortCode === undefined
            ? ""
            : text(
                value.shortCode,
                "axes.save",
                `values.${String(index)}.shortCode`
              ),
      }));
      const seen = new Set<string>();
      for (const [index, value] of values.entries()) {
        if (value.value === "")
          x.fail("INVALID", t.valueRequired, `values.${String(index)}.value`);
        const key = uniqueKey(value.value);
        if (seen.has(key))
          x.fail(
            "INVALID",
            fillText(t.valueTwice, { value: value.value }),
            `values.${String(index)}.value`
          );
        seen.add(key);
      }
      let axisId: AxisId;
      if (input.id === null) {
        const sort =
          (
            x.get<{ n: number }>(
              "SELECT COALESCE(MAX(sort), 0) AS n FROM product_axis WHERE deleted_at IS NULL"
            ) as { n: number }
          ).n + 1;
        axisId = stores.axis.insert({ name, name_key: nameKey, sort })
          .id as AxisId;
      } else {
        const row = stores.axis.get(input.id);
        if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
        stores.axis.update(input.id, x.versionOf(row, input.version), {
          name,
          name_key: nameKey,
        });
        axisId = input.id;
      }
      const current = x.all<ValueRow>(
        `SELECT id, version, axis_id, value, value_key, short_code FROM product_axis_value
         WHERE axis_id = ? AND deleted_at IS NULL`,
        axisId
      );
      const byId = new Map(current.map((row) => [row.id, row]));
      const kept = new Set<string>();
      for (const value of values)
        if (value.id !== null) {
          if (!byId.has(value.id)) x.fail("NOT_FOUND", t.valueNotFound);
          kept.add(value.id);
        }
      // Removed values go first (a value a variant uses stays), so re-adding one never trips
      // the unique key.
      for (const row of current) {
        if (kept.has(row.id)) continue;
        const used = x.get(
          `SELECT 1 AS used FROM product_variant
           WHERE deleted_at IS NULL AND EXISTS (SELECT 1 FROM json_each(axis_values) WHERE value = ?) LIMIT 1`,
          row.id
        );
        if (used !== undefined) x.fail("CONFLICT", t.valueInUse);
        stores.axisValue.remove(row.id, row.version);
      }
      // A renamed value lets its old name go: when any value (renamed or new) takes one, every
      // renamed value passes through a temporary key first (two swapping names, or a new value
      // taking the old name of a kept one), so the unique key never sees both at once.
      const renamed = values.filter(
        (value) =>
          value.id !== null &&
          (byId.get(value.id) as ValueRow).value_key !== uniqueKey(value.value)
      );
      const freedKeys = new Set(
        renamed.map(
          (value) => (byId.get(value.id as string) as ValueRow).value_key
        )
      );
      if (values.some((value) => freedKeys.has(uniqueKey(value.value))))
        for (const value of renamed) {
          const row = x.get<ValueRow>(
            "SELECT id, version FROM product_axis_value WHERE id = ?",
            value.id
          ) as ValueRow;
          stores.axisValue.update(row.id, row.version, {
            value_key: `~${row.id}`,
          });
        }
      values.forEach((value, index) => {
        const patch = {
          value: value.value,
          value_key: uniqueKey(value.value),
          short_code: value.shortCode,
          sort: index + 1,
        };
        if (value.id === null) {
          stores.axisValue.insert({ ...patch, axis_id: axisId });
          return;
        }
        const row = x.get<{ version: number }>(
          "SELECT version FROM product_axis_value WHERE id = ?",
          value.id
        ) as { version: number };
        stores.axisValue.update(value.id, row.version, patch);
      });
      // A renamed value renames every variant using it, in the same transaction.
      const productIds = relabel(axisId);
      x.emit({ type: "product.axis.saved", axisId, productIds });
      return axisId;
    });

  const saveValue = (axisId: AxisId, input: AxisValueInput): AxisValueId =>
    x.data.transaction(() => {
      const axis = list().find((item) => item.id === axisId);
      if (axis === undefined) return x.fail("NOT_FOUND", t.notFound);
      const values: AxisInput["values"][number][] = axis.values.map(
        (value) => ({
          id: value.id,
          value: value.value,
          shortCode: value.shortCode,
        })
      );
      let index = values.length;
      if (input.id === null)
        values.push({
          id: null,
          value: input.value,
          shortCode: input.shortCode ?? "",
        });
      else {
        index = values.findIndex((value) => value.id === input.id);
        if (index < 0) return x.fail("NOT_FOUND", t.valueNotFound);
        if (input.version !== undefined)
          stores.axisValue.update(input.id, input.version, {});
        // The short code stays when it is left out.
        const stored = values[index] as AxisInput["values"][number];
        values[index] = {
          id: input.id,
          value: input.value,
          shortCode: input.shortCode ?? (stored.shortCode as string),
        };
      }
      const prefix = `values.${String(index)}.`;
      try {
        save({ id: axisId, name: axis.name, values });
      } catch (error) {
        // The one value's mistakes name its own fields (value, shortCode), as its form has them.
        if (!isProductError(error)) throw error;
        throw new ProductError(error.message, error.code, {
          details: error.details,
          fields: error.fields.map((issue) => ({
            ...issue,
            field: issue.field.startsWith(prefix)
              ? issue.field.slice(prefix.length)
              : issue.field,
          })),
        });
      }
      if (input.id !== null) return input.id;
      return (
        x.get<{ id: string }>(
          `SELECT id FROM product_axis_value WHERE axis_id = ? AND value_key = ? AND deleted_at IS NULL`,
          axisId,
          uniqueKey(String(input.value).trim())
        ) as { id: string }
      ).id as AxisValueId;
    });

  return { list, save, saveValue, relabel };
};

export { createAxes, createGroups, createUnits };
export type { AxesPart, GroupNode, GroupsPart, UnitsPart };
