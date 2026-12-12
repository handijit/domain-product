import { axisValueOf } from "../helpers/axis-value.helper";
import type { Axis, AxisValues } from "../types/model";

/** "M / Siyah": a combination's values in axis order; empty for the single variant. */
const variantLabel = (
  axisValues: AxisValues,
  axisIds: readonly string[],
  axes: readonly Axis[],
  separator = " / "
): string =>
  axisIds
    .flatMap((axisId) => {
      const valueId = axisValues[axisId];
      if (valueId === undefined) return [];
      const value = axisValueOf(axes, axisId, valueId);
      return value === undefined ? [] : [value.value];
    })
    .join(separator);

export default variantLabel;
