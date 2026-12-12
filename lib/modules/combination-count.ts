/**
 * How many variants the chosen values make: 1 without axes, 0 while an axis has none. A value
 * ticked twice counts once, as `combinations` makes it once.
 */
const combinationCount = (
  axisIds: readonly string[],
  chosen: Readonly<Record<string, readonly string[]>>
): number =>
  axisIds.reduce(
    (total, axisId) => total * new Set(chosen[axisId] ?? []).size,
    1
  );

export default combinationCount;
