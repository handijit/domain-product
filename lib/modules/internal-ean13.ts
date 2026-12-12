import ean13CheckDigit from "./ean13-check-digit";

// A shop's own codes start with 2 (GS1's restricted range for in-store use).
const PREFIX = /^\d{1,11}$/;

/**
 * The internal EAN-13 of a series value: the prefix, the value padded to fill 12 digits, the
 * check digit. The prefix `2900000` gives `2900000000018` for 1.
 */
const internalEan13 = (prefix: string, value: number): string => {
  if (typeof prefix !== "string" || !PREFIX.test(prefix))
    throw new TypeError(
      `internalEan13: the prefix is 1 to 11 digits, received ${JSON.stringify(prefix)}`
    );
  const digits = String(value);
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    prefix.length + digits.length > 12
  )
    throw new RangeError(
      `internalEan13: ${String(value)} does not fit in 12 digits after ${prefix}`
    );
  const twelve = `${prefix}${digits.padStart(12 - prefix.length, "0")}`;
  return `${twelve}${String(ean13CheckDigit(twelve))}`;
};

export default internalEan13;
