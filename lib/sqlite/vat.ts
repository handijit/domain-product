import type { SqlConnection, SqlStatement } from "@handijitcom/data/sqlite";
import type { Pct2 } from "@handijitcom/decimal";

import type {
  GroupId,
  ProductId,
  ProductVat,
  VatPurpose,
} from "@handijitcom/domain-product";

/** What of a card its rate is worked out from. */
type VatCard = {
  readonly id: ProductId;
  readonly groupId: GroupId | null;
  /** The card's own rate; null when it has none. 0 is a rate. */
  readonly vatRate: Pct2 | null;
  readonly exemptionCode: string | null;
};

type VatSources = {
  /**
   * The company's rate now (`@handijitcom/app-kit`'s `companyVatRate`); null for a program without
   * VAT. Asked at each reading, so a change of it is seen at once by new lines.
   */
  readonly companyRate: () => Pct2 | null;
  /**
   * The rate of a class of cards the engine keeps outside the group tree (a restaurant's
   * materials), asked when neither the card nor a group of it gives one; null for none.
   */
  readonly classRate?: (
    card: { readonly id: ProductId; readonly groupId: GroupId | null },
    purpose: VatPurpose
  ) => Pct2 | null;
};

type VatResolver = (card: VatCard, purpose: VatPurpose) => ProductVat;

type GroupLayer = {
  name: string;
  vat_rate: number | null;
  purchase_vat_rate: number | null;
  exemption_code: string | null;
};

/** More levels than any tree has; a cycle two files' merge made ends here. */
const MAX_DEPTH = 64;

/** A group and the ones above it, the nearest first. */
const LAYERS_SQL = `WITH RECURSIVE up (id, depth) AS (
    SELECT ?, 1
    UNION ALL SELECT g.parent_id, up.depth + 1 FROM product_group g JOIN up ON up.id = g.id
      WHERE g.parent_id IS NOT NULL AND up.depth < ${String(MAX_DEPTH)})
  SELECT g.name, g.vat_rate, g.purchase_vat_rate, g.exemption_code
  FROM up JOIN product_group g ON g.id = up.id AND g.deleted_at IS NULL ORDER BY up.depth`;

/**
 * The one place a card's VAT rate is worked out: the card's own, else its nearest group's that
 * gives one (a purchase takes the group's purchase rate first), else the company's.
 */
const createVatResolver = (
  db: SqlConnection,
  { companyRate, classRate }: VatSources
): VatResolver => {
  // Kept once made: a list asks for each of its rows.
  let layers: SqlStatement | null = null;
  const ofGroups = (
    groupId: GroupId | null,
    purpose: VatPurpose
  ): { rate: Pct2; name: string; exemptionCode: string | null } | null => {
    if (groupId === null) return null;
    layers ??= db.prepare(LAYERS_SQL);
    for (const layer of layers.all(groupId) as GroupLayer[]) {
      const rate =
        purpose === "purchase"
          ? (layer.purchase_vat_rate ?? layer.vat_rate)
          : layer.vat_rate;
      if (rate !== null)
        return {
          rate: rate as Pct2,
          name: layer.name,
          exemptionCode: layer.exemption_code,
        };
    }
    return null;
  };

  return (card, purpose) => {
    // A reason belongs to a 0 % line; a rate above it takes none.
    const vat = (
      rate: Pct2,
      source: ProductVat["source"],
      {
        name = null,
        reason = null,
      }: { name?: string | null; reason?: string | null } = {}
    ): ProductVat => ({
      rate,
      source,
      groupName: name,
      exemptionCode: rate === 0 ? (card.exemptionCode ?? reason) : null,
    });
    if (card.vatRate !== null) return vat(card.vatRate, "card");
    const group = ofGroups(card.groupId, purpose);
    if (group !== null)
      return vat(group.rate, "group", {
        name: group.name,
        reason: group.exemptionCode,
      });
    const byClass = classRate?.(
      { id: card.id, groupId: card.groupId },
      purpose
    );
    if (byClass !== undefined && byClass !== null) return vat(byClass, "group");
    const company = companyRate();
    return company === null ? vat(0 as Pct2, "none") : vat(company, "company");
  };
};

/**
 * Takes the rate off the cards that would have the same one without it: once, in the engine's
 * own migration step, after its groups have their rates. Before 4.0.0 every card had to have a
 * rate, so the company's was written on each and a change of it would reach none of them.
 *
 * A card keeps its rate when emptying it would change a sale's or a purchase's (a 20 % card in a
 * 1 % group), and when it has an exemption reason. Written lines have their own rate and are not
 * touched. Answers how many cards were emptied; none in a program without VAT.
 */
const dropInheritedVatRates = (
  db: SqlConnection,
  sources: VatSources
): number => {
  if (sources.companyRate() === null) return 0;
  const resolve = createVatResolver(db, sources);
  const cards = db
    .prepare(
      `SELECT id, group_id, vat_rate FROM product_product
       WHERE deleted_at IS NULL AND vat_rate IS NOT NULL AND exemption_code IS NULL`
    )
    .all() as unknown as {
    id: ProductId;
    group_id: GroupId | null;
    vat_rate: Pct2;
  }[];
  const empty = db.prepare(
    "UPDATE product_product SET vat_rate = NULL WHERE id = ?"
  );
  let count = 0;
  for (const { id, group_id: groupId, vat_rate: today } of cards) {
    const card = { id, groupId, vatRate: null, exemptionCode: null };
    const isSame = (["sale", "purchase"] as const).every(
      (purpose) => resolve(card, purpose).rate === today
    );
    if (!isSame) continue;
    empty.run(id);
    count += 1;
  }
  return count;
};

/** The card's part of a query's row. */
type VatRow = {
  readonly group_id: string | null;
  readonly vat_rate: number | null;
  readonly exemption_code: string | null;
};

/** A row's rates for both purposes. */
const vatOfRow = (
  resolve: VatResolver,
  id: ProductId,
  row: VatRow
): { sale: ProductVat; purchase: ProductVat } => {
  const card: VatCard = {
    id,
    groupId: row.group_id as GroupId | null,
    vatRate: row.vat_rate as Pct2 | null,
    exemptionCode: row.exemption_code,
  };
  return {
    sale: resolve(card, "sale"),
    purchase: resolve(card, "purchase"),
  };
};

export { createVatResolver, vatOfRow, dropInheritedVatRates };
export type { VatCard, VatResolver, VatSources };
