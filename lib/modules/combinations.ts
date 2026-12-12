import type { Axis } from "../types/model";

/**
 * Every combination of the chosen values, in axis order and in each axis's value order; none
 * while an axis has no value chosen, one empty combination for a product without axes.
 */
const combinations = (
  axisIds: readonly string[],
  chosen: Readonly<Record<string, readonly string[]>>,
  axes: readonly Axis[]
): Record<string, string>[] => {
  let result: Record<string, string>[] = [{}];
  for (const axisId of axisIds) {
    const ticked = new Set(chosen[axisId] ?? []);
    const axis = axes.find((candidate) => candidate.id === axisId);
    const ordered =
      axis === undefined
        ? [...ticked]
        : axis.values
            .filter((value) => ticked.has(value.id))
            .map((value) => value.id);
    if (ordered.length === 0) return [];
    result = result.flatMap((combination) =>
      ordered.map((valueId) => ({ ...combination, [axisId]: valueId }))
    );
  }
  return result;
};

export default combinations;
