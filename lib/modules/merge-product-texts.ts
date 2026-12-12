import { PRODUCT_TEXTS } from "../constants/texts.constants";
import type {
  ProductTextOverrides,
  ProductTexts,
} from "../constants/texts.constants";

/** The sentences with a program's replacements over them. */
const mergeProductTexts = (
  overrides: ProductTextOverrides = {}
): ProductTexts => {
  const merged: Record<string, Record<string, string>> = {};
  for (const [group, sentences] of Object.entries(PRODUCT_TEXTS))
    merged[group] = {
      ...sentences,
      ...(overrides[group as keyof ProductTexts] as Record<string, string>),
    };
  return merged as ProductTexts;
};

export default mergeProductTexts;
