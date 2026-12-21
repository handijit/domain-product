import type { ProductCodeInput } from "../types/inputs";
import type { ProductCodeKind } from "../types/model";

/**
 * A card's codes with `code` as the first of its kind, for a form that shows one code of a kind
 * (an OEM no, a device model): a changed one takes the first one's place, an emptied one takes it
 * out, the same one leaves the list as it is. The other codes stay.
 */
const replaceFirstCode = (
  codes: readonly ProductCodeInput[],
  kind: ProductCodeKind,
  code: string
): readonly ProductCodeInput[] => {
  const wanted = code.trim();
  const first = codes.find((each) => each.kind === kind);
  if (wanted === (first?.code ?? "")) return codes;
  if (first === undefined) return [...codes, { kind, code: wanted }];
  return codes.flatMap((each) =>
    each !== first
      ? [each]
      : wanted === ""
        ? []
        : [{ kind, code: wanted, replaces: first.code }]
  );
};

export default replaceFirstCode;
