// EAN-13 (GS1 General Specifications §7.9): 12 digits and a check digit of alternating weights
// 1 and 3.
const TWELVE_DIGITS = /^\d{12}$/;

/** The check digit of an EAN-13's first 12 digits. */
const ean13CheckDigit = (twelve: string): number => {
  if (typeof twelve !== "string" || !TWELVE_DIGITS.test(twelve))
    throw new TypeError(
      `ean13CheckDigit: expected 12 digits, received ${JSON.stringify(twelve)}`
    );
  let sum = 0;
  for (let index = 0; index < 12; index += 1)
    sum += Number(twelve[index]) * (index % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
};

export default ean13CheckDigit;
