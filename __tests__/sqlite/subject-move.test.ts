import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import { describe, expect, test } from "vitest";

import type { AccountId } from "../../lib/index";
import { productInput } from "../../lib/testing";
import { openService } from "../support/db";

// Two cards of domain-party become one: what this module keeps about them follows, inside the
// merge's own transaction.

/** The module beside the real cards, wired as a program does; `refuse` stops a merge at its end. */
const open = (refuse = false) => {
  const w = openService();
  migratePartySchema(w.db);
  const { moveSubject } = w.service;
  const party = createPartyStore(w.data, {
    onContactMerge: (from, to) => {
      moveSubject("party.contact", from, to, "Aynı kişi");
    },
    onAccountMerge: (from, to) => {
      moveSubject("party.account", from, to);
      if (refuse) throw new Error("refused at the end");
    },
  });
  const card = (name: string) => {
    const contact = party.contacts.save({ kind: "customer", name }).id;
    return { contact, account: party.accounts.ensure(contact).id };
  };
  type Card = ReturnType<typeof card>;
  const merge = (keep: Card, gone: Card) =>
    party.contacts.merge({
      keepId: keep.contact,
      mergeId: gone.contact,
      mergeVersion: party.contacts.get(gone.contact)?.version as number,
    });
  return { ...w, party, card, merge };
};

/** Real records naming a card and its account. */
const fill = (
  w: ReturnType<typeof open>,
  { contact, account }: { contact: string; account: string }
): void => {
  void contact;
  const productId = w.service.products.save(
    productInput("FREN", {
      codes: [
        { kind: "supplier", code: "T-1", accountId: account as AccountId },
      ],
    })
  );
  const variantId = w.service.products.get(productId)!.variants[0]!.id;
  w.service.supplierItems.remember({
    supplierId: account as AccountId,
    kind: "seller-code",
    code: "ABC-1",
    variantId,
  });
};

describe("moveSubject", () => {
  test("no column of the module is left on the card that went", () => {
    const w = open();
    const { checked, problems } = auditPartyMerge({
      data: w.data,
      party: w.party,
    });
    expect(checked).not.toEqual([]);
    expect(problems).toEqual([]);
  });

  test("moves real records in the merge and journals each", () => {
    const w = open();
    const [keep, gone] = [w.card("Ali Yılmaz"), w.card("Ali Yilmaz")];
    fill(w, gone);
    const named = () =>
      [gone.contact, gone.account]
        .flatMap((id) => findPartyReferences(w.db, id))
        .filter((column) => !column.startsWith("party_"));
    expect(named()).not.toEqual([]);
    w.merge(keep, gone);
    expect(named()).toEqual([]);
    expect(w.data.journal.verify().ok).toBe(true);
  });

  test("a merge refused at its end leaves every row where it was", () => {
    const w = open(true);
    const [keep, gone] = [w.card("Ali Yılmaz"), w.card("Ali Yilmaz")];
    fill(w, gone);
    const named = () =>
      [gone.contact, gone.account, keep.contact, keep.account].map((id) =>
        findPartyReferences(w.db, id)
      );
    const before = named();
    expect(() => w.merge(keep, gone)).toThrow("refused at the end");
    expect(named()).toEqual(before);
  });

  test("refuses to move a record to itself", () => {
    const w = open();
    expect(() => w.service.moveSubject("party.contact", "a", "a")).toThrow(
      TypeError
    );
  });

  test("a supplier code both accounts knew stays as the kept one had it", () => {
    const w = open();
    const [keep, gone] = [w.card("Acme"), w.card("Acme Ltd")];
    const variantOf = (code: string) =>
      w.service.products.get(w.service.products.save(productInput(code)))!
        .variants[0]!.id;
    const [first, second] = [variantOf("A"), variantOf("B")];
    const remember = (
      card: { account: string },
      code: string,
      variantId: typeof first
    ) =>
      w.service.supplierItems.remember({
        supplierId: card.account as AccountId,
        kind: "seller-code",
        code,
        variantId,
      });
    remember(keep, "X-1", first);
    remember(gone, "X-1", second);
    remember(gone, "X-2", second);
    w.merge(keep, gone);
    expect(
      w.db
        .prepare(
          "SELECT code, variant_id FROM product_supplier_item WHERE deleted_at IS NULL AND supplier_id = ? ORDER BY code"
        )
        .all(keep.account)
    ).toEqual([
      { code: "X-1", variant_id: first },
      { code: "X-2", variant_id: second },
    ]);
  });
});
