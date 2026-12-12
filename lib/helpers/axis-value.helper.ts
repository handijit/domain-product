import type { Axis, AxisValue } from "../types/model";

/** The value `valueId` of the axis `axisId`, when both are in `axes`. */
const axisValueOf = (
  axes: readonly Axis[],
  axisId: string,
  valueId: string
): AxisValue | undefined =>
  axes
    .find((axis) => axis.id === axisId)
    ?.values.find((value) => value.id === valueId);

export { axisValueOf };
