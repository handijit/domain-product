/** GİB's codes of the shipped units it has a code for (UBL-TR Kod Listeleri 1.43, section 1.5). */
const UNIT_CODES: ReadonlyMap<string, string> = new Map([
  ["kg", "KGM"],
  ["g", "GRM"],
  ["m", "MTR"],
  ["m²", "MTK"],
  ["lt", "LTR"],
  ["çift", "PR"],
  ["takım", "SET"],
]);

/**
 * GİB's unit code of a unit by its symbol, for a line of an e-document. Its list has no box, packet
 * or carton: goods counted in them, and a unit of the user's own, are written as pieces (`C62`).
 */
const unitCodeOf = (symbol: string): string =>
  UNIT_CODES.get(symbol.trim().toLocaleLowerCase("tr-TR")) ?? "C62";

export { unitCodeOf };
