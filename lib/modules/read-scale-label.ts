import type { BarcodeRuleLayout } from "../types/model";
import isValidEan13 from "./is-valid-ean13";

/**
 * Reads a scale label's EAN-13 (prefix, PLU, value, check digit) with the rule of the longest
 * prefix it starts with: a shop's `270` rule goes before its `27`. The PLU is a number, so the
 * zeros a rule pads it with do not matter. Null when no rule's prefix matches or the code is not
 * 13 digits with a correct check digit.
 */
const readScaleLabel = <Rule extends BarcodeRuleLayout>(
  code: string,
  rules: readonly Rule[]
): { rule: Rule; plu: number; units: number } | null => {
  const digits = code.trim();
  if (!isValidEan13(digits)) return null;
  let rule: Rule | null = null;
  for (const each of rules)
    if (
      digits.startsWith(each.prefix) &&
      (rule === null || each.prefix.length > rule.prefix.length)
    )
      rule = each;
  if (rule === null) return null;
  const pluEnd = rule.prefix.length + rule.itemDigits;
  return {
    rule,
    plu: Number(digits.slice(rule.prefix.length, pluEnd)),
    units: Number(digits.slice(pluEnd, 12)),
  };
};

export default readScaleLabel;
