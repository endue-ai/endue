// Reading the index past one page (docs/qa/TESTING.md, "Odd cases"): what is counted or picked from
// is read on, page after page, up to its most, and says whether there was more.
import { describe, expect, it } from "vitest";
import { PAGE_MOST, readsOf } from "./reads";

/** A core whose `data.query` pages `n` items as the index does. */
function core(n: number) {
  const asked: { limit: number; cursor?: string }[] = [];
  const call = async (method: string, params: { query: { limit: number; cursor?: string } }) => {
    if (method !== "data.query") throw new Error(method);
    const { limit, cursor } = params.query;
    asked.push({ limit, ...(cursor ? { cursor } : {}) });
    const start = Number(cursor ?? 0);
    const end = Math.min(n, start + limit);
    const items = Array.from({ length: end - start }, (_, i) => ({
      id: `${start + i}`,
      kind: "run",
    }));
    return { items, ...(end < n ? { cursor: String(end) } : {}) };
  };
  return { core: { call } as never, asked };
}

describe("queryMany", () => {
  it("reads every page up to its most, and says whether there was more", async () => {
    for (const [n, most, length, more] of [
      [0, 1000, 0, false],
      [1, 1000, 1, false],
      [PAGE_MOST, 1000, PAGE_MOST, false],
      [PAGE_MOST + 1, 1000, PAGE_MOST + 1, false],
      [1000, 1000, 1000, false],
      [1001, 1000, 1000, true],
      [5000, 1000, 1000, true],
      [3, 2, 2, true],
      [2, 2, 2, false],
    ] as const) {
      const { core: c, asked } = core(n);
      const found = await readsOf(c, () => "en").queryMany("run", {}, most);
      expect([n, most, found.items.length, found.more]).toEqual([n, most, length, more]);
      expect(new Set(found.items.map((i) => (i as { id: string }).id)).size).toBe(length);
      for (const page of asked) expect(page.limit).toBeLessThanOrEqual(PAGE_MOST);
      // Never a page past what it needs to know there is more.
      expect(asked.length).toBeLessThanOrEqual(Math.ceil((most + 1) / PAGE_MOST));
    }
  });

  it("keeps the query's own conditions and passes the cursor on", async () => {
    const seen: unknown[] = [];
    const call = async (_: string, params: { query: Record<string, unknown> }) => {
      seen.push(params.query);
      return params.query.cursor
        ? { items: [{ id: "b", kind: "run" }] }
        : { items: [{ id: "a", kind: "run" }], cursor: "next" };
    };
    const where = [{ field: "state", op: "eq", value: "done" }];
    const found = await readsOf({ call } as never, () => "en").queryMany("run", { where }, 10);
    expect(found.items).toHaveLength(2);
    expect(seen).toEqual([
      { kinds: ["run"], where, limit: 11 },
      { kinds: ["run"], where, limit: 10, cursor: "next" },
    ]);
  });
});
