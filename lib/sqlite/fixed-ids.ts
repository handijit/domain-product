import { fixedId as dataFixedId } from "@handijitcom/data/sqlite";

import { SEED_AXES, SYSTEM_UNITS } from "@handijitcom/domain-product";
import type { AxisId, AxisValueId, UnitId } from "@handijitcom/domain-product";

// The ids of the rows the module ships (stock extraction SÇ8): the same in every file, made
// by any installation, so two files never hold two "Adet"s that a sync would have to
// rename apart. `uuidV7From(0, SHA-256("product.<entity>|<natural key>"))`: the time field is 0, so
// a shipped row sorts before every row a user made.

/**
 * The fixed id of a shipped row: its entity (`product.unit`) and natural key. The same id as
 * `@handijitcom/data`'s `fixedId`.
 */
const fixedId = (entity: string, key: string): string =>
  dataFixedId(entity, key);

/** The fixed id of a shipped unit, by the symbol it was shipped with (`adet`). */
const systemUnitId = (symbol: string): UnitId =>
  fixedId("product.unit", symbol);

/** The fixed id of a shipped axis, by the name it was shipped with (`Beden`). */
const seedAxisId = (name: string): AxisId => fixedId("product.axis", name);

/** The fixed id of a shipped axis value, by its axis's and its own shipped names. */
const seedAxisValueId = (axis: string, value: string): AxisValueId =>
  fixedId("product.axis_value", `${axis}|${value}`);

/** The ids of every shipped row, in shipping order. */
const SEED_IDS: Readonly<{
  units: UnitId[];
  axes: AxisId[];
  values: AxisValueId[];
}> = Object.freeze({
  units: SYSTEM_UNITS.map((unit) => systemUnitId(unit.symbol)),
  axes: SEED_AXES.map((axis) => seedAxisId(axis.name)),
  values: SEED_AXES.flatMap((axis) =>
    axis.values.map(([value]) => seedAxisValueId(axis.name, value))
  ),
});

export { fixedId, SEED_IDS, seedAxisId, seedAxisValueId, systemUnitId };
