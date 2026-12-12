import { isServiceError } from "@handijitcom/data";

import type ProductError from "../core/ProductError";

/** True for an `ProductError`, also one from another copy of this package or another process. */
const isProductError = (value: unknown): value is ProductError =>
  isServiceError(value, "ProductError");

export default isProductError;
