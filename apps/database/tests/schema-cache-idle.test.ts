// A pass that finds nothing changed (PG-06, PG-30) leaves the model the editor binds against as it
// is, so the parse worker is not sent it again, and the store too; a schema read again, or a
// connection removed, does not. And what a draw asks of a cache of very many schemas, or partitions, is asked once each.
import { expect, it, vi } from "vitest";
import { forgetModels, problemModel } from "../ui/diagnose/model.js";
import { chunkKey, indexKey, STAMP_MS } from "../ui/schema-cache/store.js";
import { viewOf } from "../ui/schema-cache/view.js";
import { shop } from "./pg-catalog";
import { cacheOver, memoryStore, PG } from "./schema-cache-helpers";

it("a pass that finds nothing changed keeps the model; one that does makes another", async () => {
  const model = shop();
  let tick = 0;
  const { cache } = cacheOver(() => model, {});
  vi.spyOn(Date, "now").mockImplementation(() => ++tick);
  await cache.open(PG);
  await cache.settled(PG);
  const made = () => problemModel(PG.id, cache.view(PG));
  const first = made();
  expect(first?.schemas.map((s) => s.name)).toContain("public");
  const readAt = cache.view(PG)?.readAt;
  await cache.refresh(PG);
  expect(cache.view(PG)?.readAt).not.toBe(readAt);
  expect(made()).toBe(first);
  await cache.refresh(PG, { schemas: ["sales"] });
  const second = made();
  expect(second).not.toBe(first);
  forgetModels("c-other");
  expect(made()).toBe(second);
  forgetModels(PG.id);
  expect(made()).not.toBe(second);
  vi.restoreAllMocks();
});

it("a pass that finds nothing changed writes nothing, but the time of the check once a minute", async () => {
  const model = shop();
  const store = memoryStore();
  let now = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const { cache } = cacheOver(() => model, { store });
  await cache.open(PG);
  await cache.settled(PG);
  const index = () => store.values.get(indexKey(PG.id)) as { readAt: number };
  expect(index().readAt).toBe(now);
  store.sets.length = 0;
  const written = vi.spyOn(JSON, "stringify");
  now += STAMP_MS / 2;
  await cache.refresh(PG);
  expect(store.sets).toEqual([]);
  // The index to compare, and no schema's rows.
  expect(written.mock.calls.length).toBeLessThan(10);
  written.mockRestore();
  expect(cache.view(PG)?.readAt).toBe(now);
  now += STAMP_MS;
  await cache.refresh(PG);
  expect(store.sets).toEqual([indexKey(PG.id)]);
  expect(index().readAt).toBe(now);
  // What did change is written.
  store.sets.length = 0;
  now += 1;
  await cache.refresh(PG, { schemas: ["sales"] });
  expect(store.sets).toEqual([chunkKey(PG.id, 2), indexKey(PG.id)]);
  vi.restoreAllMocks();
});

it("the partitions of a table join their schema without a look through it for each", () => {
  const parts = Array.from({ length: 2000 }, (_, i) => ({
    kind: "partition",
    name: `p${i}`,
    def: { schema: "public" },
  }));
  const view = {
    all: () => [{ name: "public", system: false, held: true }],
    read: () => 1,
    objects: () => [{ name: "events", kind: "table" }],
    columns: () => [],
    parts: () => [...parts, ...parts],
  };
  const some = vi.spyOn(Array.prototype, "some");
  const model = problemModel("c-parts", view as never);
  const looked = some.mock.calls.length;
  some.mockRestore();
  expect(model?.schemas[0]?.relations).toHaveLength(2001);
  expect(looked).toBeLessThan(10);
});

it("whether a schema is read is asked of the list once, not once a schema", () => {
  let reads = 0;
  const all = Array.from({ length: 500 }, (_, i) => {
    const row = [`s${i}`, ""] as [string, string];
    return Object.defineProperty(row, 1, {
      get: () => {
        reads++;
        return i % 2 ? "s" : "";
      },
    });
  });
  const held = { schemas: new Map(), all, chosen: null, over: new Set() };
  const view = viewOf(held as never, false);
  const chosen = all.map(([name]) => view.chosen(name));
  expect(chosen.slice(0, 4)).toEqual([true, false, true, false]);
  expect(view.chosen("none")).toBe(true);
  expect(reads).toBeLessThanOrEqual(500);
});
