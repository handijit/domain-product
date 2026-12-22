import { expect, it } from "vitest";

import { productInput } from "../../lib/testing";
import { openService } from "../support/db";

it("saves, removes, brings back and rebuilds many cards without a rowid Node cannot report", () => {
  // Regression: a row taken out of the index left the connection's last rowid past 2^53, and
  // Node 26 threw "Value is too large to be represented as a JavaScript number".
  const { service } = openService();
  const CARDS = 200;
  const ids = Array.from({ length: CARDS }, (_, at) =>
    service.products.save(productInput(`K${String(at)}`, { name: "Kalem" }))
  );
  expect(service.products.remove(ids).done).toBe(CARDS);
  expect(service.search.products("kalem")).toEqual([]);
  expect(service.products.restore(ids).done).toBe(CARDS);
  expect(service.search.rebuild()).toBe(CARDS);
  expect(service.search.products("kalem")).toHaveLength(CARDS);
});
