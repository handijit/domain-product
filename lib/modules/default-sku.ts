import { axisValueOf } from "../helpers/axis-value.helper";
import type { Axis, AxisValues } from "../types/model";

const SPACES = /\s+/g;

/**
 * The stock code a combination gets: `<code>-<short code>-<short code>` (the value itself when
 * it has no short code), upper case without spaces; the code itself for no combination.
 */
const defaultSku = (
  code: string,
  axisValues: AxisValues,
  axisIds: readonly string[],
  axes: readonly Axis[]
): string => {
  const parts = axisIds.flatMap((axisId) => {
    const valueId = axisValues[axisId];
    if (valueId === undefined) return [];
    const value = axisValueOf(axes, axisId, valueId);
    const short =
      value === undefined
        ? valueId
        : value.shortCode.trim() || value.value.trim();
    return [short.toLocaleUpperCase("tr-TR").replace(SPACES, "")];
  });
  return [code.trim(), ...parts].join("-");
};

export default defaultSku;
