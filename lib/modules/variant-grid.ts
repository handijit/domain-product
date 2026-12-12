import type { Axis, AxisValue, Variant } from "../types/model";

/** A cell of the grid: the active variant of that combination, or null when there is none. */
type GridCell = { variantId: Variant["id"]; sku: string } | null;

/** The grid of a product with options: the last axis across, the others down. */
type VariantGrid = {
  /** The axes down, joined ("Beden"); the axis across ("Renk"). */
  rowTitle: string;
  columnTitle: string;
  columns: string[];
  rows: { label: string; cells: GridCell[] }[];
};

/**
 * The size × colour grid of a product (motor §15 S2, "mal kabulde ızgaraya miktar girilir"):
 * the last axis across, the others down, each cell one active variant. A product with one axis
 * has one column; a combination the product does not have is an empty cell; a row without any
 * variant is left out.
 */
const variantGrid = (
  product: {
    axisIds: readonly string[];
    variants: readonly Pick<Variant, "id" | "sku" | "axisValues" | "status">[];
  },
  axes: readonly Axis[],
  separator = " / "
): VariantGrid => {
  const productAxes = product.axisIds
    .map((axisId) => axes.find((axis) => axis.id === axisId))
    .filter((axis): axis is Axis => axis !== undefined);
  const active = product.variants.filter(
    (variant) => variant.status === "active"
  );
  const used = (axis: Axis): AxisValue[] =>
    axis.values.filter((value) =>
      active.some((variant) => variant.axisValues[axis.id] === value.id)
    );
  const across = productAxes.length > 1 ? productAxes.at(-1) : undefined;
  const down = across === undefined ? productAxes : productAxes.slice(0, -1);
  let combos: { label: string[]; values: Record<string, string> }[] = [
    { label: [], values: {} },
  ];
  for (const axis of down)
    combos = combos.flatMap((combo) =>
      used(axis).map((value) => ({
        label: [...combo.label, value.value],
        values: { ...combo.values, [axis.id]: value.id },
      }))
    );
  const columnValues = across === undefined ? [null] : used(across);
  const rows = combos
    .map((combo) => ({
      label: combo.label.join(separator),
      cells: columnValues.map((value): GridCell => {
        const variant = active.find(
          (candidate) =>
            Object.entries(combo.values).every(
              ([axisId, valueId]) => candidate.axisValues[axisId] === valueId
            ) &&
            (value === null ||
              candidate.axisValues[(across as Axis).id] === value.id)
        );
        return variant === undefined
          ? null
          : { variantId: variant.id, sku: variant.sku };
      }),
    }))
    .filter((row) => row.cells.some((cell) => cell !== null));
  return {
    rowTitle: down.map((axis) => axis.name).join(separator),
    columnTitle: across?.name ?? "",
    columns: columnValues.map((value) => value?.value ?? ""),
    rows,
  };
};

export type { GridCell, VariantGrid };
export default variantGrid;
