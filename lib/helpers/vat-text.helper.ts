import type { ProductVat } from "../types/model";

const RATE = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

/** Where a rate comes from, as a card's page and form say it. */
const sourceOf = ({ groupName, source }: ProductVat): string => {
  switch (source) {
    case "card":
      return "bu karta özel";
    case "group":
      return groupName === null ? "grubundan" : `${groupName} grubundan`;
    default:
      return "Firma ayarından";
  }
};

/**
 * A card's or a group's rate with its source: `%1, Gıda grubundan`, `%20, Firma ayarından`,
 * `%10, bu karta özel`. Empty in a program without VAT.
 */
const vatText = (vat: ProductVat): string =>
  vat.source === "none"
    ? ""
    : `%${RATE.format(vat.rate / 100)}, ${sourceOf(vat)}`;

export { vatText };
