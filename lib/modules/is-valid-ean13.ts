import ean13CheckDigit from "./ean13-check-digit";

const THIRTEEN_DIGITS = /^\d{13}$/;

/** Whether a code is 13 digits whose last one is the check digit of the others. */
const isValidEan13 = (code: string): boolean =>
  typeof code === "string" &&
  THIRTEEN_DIGITS.test(code) &&
  ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);

export default isValidEan13;
