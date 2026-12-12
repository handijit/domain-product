import type { FieldIssue } from "@handijitcom/data";

import ProductError from "../core/ProductError";

/** A refusal of several fields at once: the first issue's sentence is the message. */
const invalidFields = (
  issues: readonly FieldIssue[],
  fallback: string
): ProductError =>
  new ProductError(issues[0]?.message ?? fallback, "INVALID", {
    fields: [...issues],
  });

export default invalidFields;
