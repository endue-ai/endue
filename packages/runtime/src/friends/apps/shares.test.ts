import { describe, expect, it } from "vitest";
import { SHARES_KEY, type Share, Shares, SLOTS } from "./shares";

/** A store that is slow to write, as the core's may be. */
function store(values: Record<string, unknown> = {}) {
  const writes: string[] = [];
  const core = {
    call: async (method: string, params: { key: string; value?: unknown }) => {
      await Promise.resolve();
      if (method === "store.get") return { value: values[params.key] ?? null };
      writes.push(params.key);
      values[params.key] = JSON.parse(JSON.stringify(params.value));
      return {};
    },
  };
  return { shares: new Shares(core as never), values, writes };
}

const pair = (id: string, slot: number, open = true) => ({ id, name: id, slot, open });
const share = (id: string, pairs = [pair("a", 0)], mine = true): Share => ({
  id,
  app: `local.${id}`,
  name: id,
  mine,
  keys: ["items"],
  with: pairs,
});
const change = (n: number, text: string) => ({ n, on: 0, data: { text } });

describe("what is kept of apps used together", () => {
  it("comes back whole after a restart", async () => {
    const { shares, values } = store();
    shares.put(share("list"));
    shares.states(0, { sent: [change(1, "a"), change(4, "b")], taken: [change(2, "c")] });
    await shares.settled();
    const [left, more] = await store(values).shares.load();
    expect(more).toBeUndefined();
    expect(left?.share).toEqual(share("list"));
    expect(left?.states.get("a")).toEqual({
      sent: [change(1, "a"), change(4, "b")],
      taken: [change(2, "c")],
    });
  });

  it("many changes in one turn are one write of each", async () => {
    const { shares, writes } = store();
    shares.put(share("list"));
    for (let n = 1; n <= 50; n += 1)
      shares.states(0, { sent: [change(n, "가".repeat(n))], taken: [change(0, "")] });
    await shares.settled();
    expect(writes.length).toBeLessThan(8);
  });

  it("a friend has a slot of their own, and it is empty once they do not use it", async () => {
    const { shares, values } = store();
    expect(shares.slot()).toBe(0);
    shares.put(share("list", [pair("a", 0), pair("b", 1)]));
    shares.states(1, { sent: [change(1, "x")], taken: [change(1, "y")] });
    expect(shares.slot()).toBe(2);
    shares.put(share("list"));
    await shares.settled();
    expect(shares.slot()).toBe(1);
    expect(values["eris.friends.app-1.sent"]).toBeNull();
    const all = Array.from({ length: SLOTS }, (_, slot) => pair(`f${slot}`, slot));
    shares.put(share("list", all));
    expect(shares.slot()).toBeUndefined();
    shares.drop("list");
    await shares.settled();
    expect(shares.list()).toEqual([]);
    expect(values[SHARES_KEY]).toEqual([]);
  });

  it("an app a friend sent waits over a restart, but not one too large to keep", async () => {
    const offer = { kind: "app.open", share: "list", files: [{ path: "index.html", text: "a" }] };
    const large = { ...offer, files: [{ path: "index.html", text: "a".repeat(70_000) }] };
    for (const [sent, kept] of [
      [offer, offer],
      [large, undefined],
    ]) {
      const { shares, values } = store();
      shares.put(share("list", [pair("a", 0, false)], false));
      shares.offer(0, sent as never);
      await shares.settled();
      const [left] = await store(values).shares.load();
      expect(left?.offer).toEqual(kept);
    }
  });

  it("what is broken, or of an older desk, is left out", async () => {
    const good = share("list");
    const { shares } = store({
      [SHARES_KEY]: [null, 3, {}, { ...good, with: [] }, { ...good, with: [{ id: "a" }] }, good],
      "eris.friends.app-0.sent": { n: "one" },
    });
    const left = await shares.load();
    expect(left.map((one) => one.share)).toEqual([good]);
    expect(left[0]?.states.get("a")?.sent).toEqual([{ n: 0, on: 0, data: {} }]);
    expect(await store({ [SHARES_KEY]: "no" }).shares.load()).toEqual([]);
  });
});
