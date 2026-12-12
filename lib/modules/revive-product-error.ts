import type { ServiceFailure } from "@handijitcom/data";

import ProductError from "../core/ProductError";
import type { ProductErrorCode } from "../core/ProductError";

/** An `ProductError` rebuilt from a failure that crossed a process (data's service client). */
const reviveProductError = (failure: ServiceFailure): ProductError =>
  new ProductError(failure.message, failure.code as ProductErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

export default reviveProductError;
