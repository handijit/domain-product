import type { FieldIssue } from "@handijitcom/data";
import { mulDiv } from "@handijitcom/decimal";
import type { Kurus, Qty4 } from "@handijitcom/decimal";

import {
  BARCODE_RULE_MEASURES,
  BASE_FACTOR,
  invalidFields,
  readScaleLabel,
} from "@handijitcom/domain-product";
import type {
  BarcodeRule,
  BarcodeRuleId,
  BarcodeRuleInput,
  BarcodeRuleMeasure,
  LookupResult,
  ProductId,
  ScaleLabel,
  ScanResult,
  VariantId,
} from "@handijitcom/domain-product";

import type { Internals } from "./context";
import { systemUnitId } from "./fixed-ids";
import type { LookupsPart } from "./lookups";

/** The rules a shop's scale labels are read with, and a scan through them. */
type BarcodeRulesPart = {
  /** The live rules, by prefix. */
  readonly list: () => BarcodeRule[];
  /** Adds or changes a rule; every refusal of it at once (`INVALID`). */
  readonly save: (input: BarcodeRuleInput) => BarcodeRuleId;
  readonly remove: (id: BarcodeRuleId, version?: number) => void;
  /**
   * A scanned or typed code: what `barcodes.lookup` finds first, then a scale label by its rule
   * and the PLU of a variant (`label` then holds the weight or the price).
   */
  readonly resolve: (code: string, purpose?: "purchase" | "sale") => ScanResult;
};

type RuleRow = {
  id: string;
  version: number;
  name: string;
  prefix: string;
  item_digits: number;
  value_digits: number;
  decimals: number;
  measure: BarcodeRuleMeasure;
};

/** Grams of one kilogram: a weight label counts kilograms. */
const GRAMS = 1000;

const createBarcodeRules = (
  x: Internals,
  lookups: LookupsPart
): BarcodeRulesPart => {
  const t = x.texts.barcodeRules;
  const store = x.stores.barcodeRule;

  const list = (): BarcodeRule[] =>
    x
      .all<RuleRow>(
        `SELECT id, version, name, prefix, item_digits, value_digits, decimals, measure
         FROM product_barcode_rule WHERE deleted_at IS NULL ORDER BY prefix, id`
      )
      .map((row) => ({
        id: row.id,
        version: row.version,
        name: row.name,
        prefix: row.prefix,
        itemDigits: row.item_digits,
        valueDigits: row.value_digits,
        decimals: row.decimals,
        measure: row.measure,
      }));

  const save = (input: BarcodeRuleInput): BarcodeRuleId =>
    x.data.transaction(() => {
      if (typeof input.name !== "string" || typeof input.prefix !== "string")
        throw new TypeError(
          "barcodeRules.save: name and prefix must be strings"
        );
      if (
        !(BARCODE_RULE_MEASURES as readonly unknown[]).includes(input.measure)
      )
        throw new TypeError(
          `barcodeRules.save: measure is one of ${BARCODE_RULE_MEASURES.join(", ")}, received ${String(input.measure)}`
        );
      const issues: FieldIssue[] = [];
      const add = (field: string, message: string): void => {
        issues.push({ field, message });
      };
      const name = input.name.trim();
      const prefix = input.prefix.trim();
      const { itemDigits, valueDigits, decimals } = input;
      if (name === "") add("name", t.nameRequired);
      if (!/^2\d{0,9}$/.test(prefix)) add("prefix", t.prefixInvalid);
      else if (
        x.get(
          "SELECT 1 AS taken FROM product_barcode_rule WHERE prefix = ? AND deleted_at IS NULL AND id IS NOT ?",
          prefix,
          input.id
        ) !== undefined
      )
        add("prefix", t.prefixTaken);
      const isCount = (value: number, least: number): boolean =>
        Number.isSafeInteger(value) && value >= least;
      if (
        !isCount(itemDigits, 1) ||
        !isCount(valueDigits, 1) ||
        prefix.length + itemDigits + valueDigits !== 12
      )
        add("itemDigits", t.digitsInvalid);
      if (!isCount(decimals, 0) || decimals > valueDigits)
        add("decimals", t.decimalsInvalid);
      if (issues.length > 0) throw invalidFields(issues, t.saveFailed);
      const values = {
        name,
        prefix,
        item_digits: itemDigits,
        value_digits: valueDigits,
        decimals,
        measure: input.measure,
      };
      if (input.id === null) return store.insert(values).id as BarcodeRuleId;
      const row = store.get(input.id);
      if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
      store.update(input.id, x.versionOf(row, input.version), values);
      return input.id;
    });

  const remove = (id: BarcodeRuleId, version?: number): void =>
    x.data.transaction(() => {
      const row = store.get(id);
      if (row === undefined) return x.fail("NOT_FOUND", t.notFound);
      store.remove(id, x.versionOf(row, version));
    });

  /**
   * Base units in one kilogram of a product, as a fraction: its base unit is kilogram or gram, or
   * it has one of them as a unit of its own. Null for a product that is not weighed.
   */
  const perKilogram = (productId: ProductId): number | null =>
    x.get<{ factor: number }>(
      `SELECT factor * CASE unit_id WHEN ?2 THEN ${String(GRAMS)} ELSE 1 END AS factor FROM (
         SELECT base_unit_id AS unit_id, ${String(BASE_FACTOR)} AS factor, 0 AS rank FROM product_product WHERE id = ?1
         UNION ALL SELECT unit_id, factor, 1 FROM product_product_unit WHERE product_id = ?1 AND deleted_at IS NULL)
       WHERE unit_id IN (?2, ?3) ORDER BY rank, unit_id = ?2 LIMIT 1`,
      productId,
      systemUnitId("g"),
      systemUnitId("kg")
    )?.factor ?? null;

  const variantOf = (plu: number): VariantId | undefined =>
    x.get<{ id: string }>(
      "SELECT id FROM product_variant WHERE scale_plu = ? AND deleted_at IS NULL",
      plu
    )?.id;

  const resolve = (code: string, purpose?: "purchase" | "sale"): ScanResult => {
    const direct = lookups.lookup(code, purpose);
    if (direct.found) return { ...direct, label: null };
    const read = readScaleLabel(direct.code, list());
    if (read === null) return { ...direct, label: null };
    const { rule, plu, units } = read;
    const label = (
      quantity: Qty4 | null,
      amount: Kurus | null
    ): ScaleLabel => ({
      ruleId: rule.id,
      measure: rule.measure,
      plu,
      units,
      decimals: rule.decimals,
      quantity,
      amount,
    });
    const scale = 10 ** rule.decimals;
    const amount =
      rule.measure === "price" ? (mulDiv(units, 100, scale) as Kurus) : null;
    const variantId = variantOf(plu);
    const found: LookupResult =
      variantId === undefined ? direct : lookups.ofVariant(variantId);
    if (!found.found) return { ...direct, label: label(null, amount) };
    const factor =
      rule.measure === "weight" ? perKilogram(found.productId) : null;
    return {
      ...found,
      label: label(
        factor === null ? null : (mulDiv(units, factor, scale) as Qty4),
        amount
      ),
    };
  };

  return { list, save, remove, resolve };
};

export { createBarcodeRules };
export type { BarcodeRulesPart };
