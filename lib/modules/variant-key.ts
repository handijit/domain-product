import type { AxisValues } from "../types/model";

// The size × colour model of a product with options (motor §15 S2): a product names its axes in
// its order, each variant one value of each. Pure: the card screen, the document grid and the
// service share it.

/** The key of a combination: `axisId:valueId` pairs in the product's axis order; `default` for none. */
const variantKey = (
  axisValues: AxisValues,
  axisIds: readonly string[]
): string => {
  const parts = axisIds.flatMap((axisId) => {
    const valueId = axisValues[axisId];
    return valueId === undefined ? [] : [`${axisId}:${valueId}`];
  });
  return parts.length === 0 ? "default" : parts.join("|");
};

export default variantKey;
