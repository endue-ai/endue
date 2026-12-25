// PG-80: as the person types in the palette, each letter looks only at the names the letters before
// it matched, with the same answers; and a cache read from the app's store is not kept beside the
// same one in memory.
import { expect, it, vi } from "vitest";
import { best } from "../ui/features/palette/match.js";
import { createSources } from "../ui/features/palette/sources.js";
import { PG } from "./schema-cache-helpers";

const WORDS = ["order", "customer", "invoice", "line", "item", "product", "Σίσυφος", "stock"];
const names = Array.from({ length: 4000 }, (_, i) =>
  `${WORDS[i % 8]}_${WORDS[(i * 3 + 1) % 8]}_${i}`.toLowerCase(),
);

it("each letter looks at what the letters before it matched, and finds the same", () => {
  let read = 0;
  const block = () =>
    names.map((name, i) => ({
      get name() {
        read++;
        return name;
      },
      qualified: `public.${name}`,
      rank: i % 3,
    }));
  const typed = block();
  const found = (query: string, names = typed) =>
    best([names], query, 8).map((f) => f.item.qualified);
  for (const word of ["order_cust", "ol", "public.in", "i c", "σίσ", "zzz", "order"]) {
    for (let n = 1; n <= word.length; n++)
      expect(found(word.slice(0, n)), word.slice(0, n)).toEqual(found(word.slice(0, n), block()));
  }
  // Letters taken away, or others, look at every name again.
  expect(found("or")).toEqual(found("or", block()));
  expect(found("cust")).toEqual(found("cust", block()));

  found("in");
  read = 0;
  found("inv");
  expect(read).toBeGreaterThan(0);
  expect(read).toBeLessThan(names.length);
  found("zz");
  read = 0;
  found("zzz");
  expect(read).toBe(0);
});

it("a cache read from the store goes once the same one is in memory", async () => {
  const store = { get: vi.fn(async () => undefined), set: vi.fn() };
  const memory = { schemas: () => ["public"] };
  let view: typeof memory | undefined;
  const sources = createSources({
    connections: () => [PG],
    view: () => view as never,
    store: store as never,
  });
  await sources.viewFor(PG);
  await sources.viewFor(PG);
  const once = store.get.mock.calls.length;
  expect(once).toBeGreaterThan(0);
  view = memory;
  expect(await sources.viewFor(PG)).toBe(memory);
  view = undefined;
  await sources.viewFor(PG);
  expect(store.get.mock.calls.length).toBe(2 * once);
});
