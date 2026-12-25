import { expect, it } from "vitest";
import { createBaseline, DAY, daysOf, setOf } from "../ui/baseline.js";
import { START } from "./fixtures";

/** A baseline on a store in memory and a clock the test moves. */
function baselineOf(days = 14, store = new Map<string, unknown>()) {
  let now = START;
  const bridge = {
    async call(method: string, params: { key: string; value?: unknown }) {
      if (method === "store.get")
        return store.has(params.key) ? { value: store.get(params.key) } : {};
      store.set(params.key, structuredClone(params.value));
      return {};
    },
  };
  const baseline = createBaseline({ bridge, clock: { now: () => now }, days: () => days });
  return { baseline, store, at: (ms: number) => (now = START + ms) };
}

it("an owner's usual set is the networks and countries it reached in the last endue.traffic.baseline days", async () => {
  expect([undefined, 0, 91, 2.5, "7"].map(daysOf)).toEqual([14, 14, 14, 14, 14]);
  expect([1, 14, 90].map(daysOf)).toEqual([1, 14, 90]);

  for (const days of [1, 14, 90]) {
    const { baseline, store, at } = baselineOf(days);
    baseline.feed("program node", { networks: ["AS64500"], countries: ["NZ"] });
    at(DAY / 2);
    baseline.feed("program node", { networks: ["AS64501"], countries: ["JP"] });
    // Still in the set on its last day, out of it after.
    at(days * DAY);
    expect(baseline.usual("program node", "networks", "AS64500"), String(days)).toBe(true);
    expect(baseline.usual("program node", "countries", "NZ")).toBe(true);
    at(days * DAY + 1);
    expect(baseline.usual("program node", "networks", "AS64500"), String(days)).toBe(false);
    expect(baseline.usual("program node", "countries", "NZ")).toBe(false);
    expect(baseline.usual("program node", "networks", "AS64501")).toBe(true);
    expect(baseline.usual("program node", "countries", "JP")).toBe(true);
    // What was last seen before that is not kept either.
    await baseline.save(true);
    const kept = (store.get("usual") as { owners: Record<string, Record<string, object>> }).owners;
    expect(Object.keys(kept["program node"]?.networks ?? {})).toEqual(["AS64501"]);
    expect(Object.keys(kept["program node"]?.countries ?? {})).toEqual(["JP"]);

    // Read again, it is the same set.
    const again = createBaseline({
      ...{ bridge: { call: async () => ({ value: store.get("usual") }) } },
      ...{ clock: { now: () => START + days * DAY + 1 }, days: () => days },
    });
    await again.load();
    expect(again.usual("program node", "networks", "AS64501")).toBe(true);
    expect(again.usual("program node", "networks", "AS64500")).toBe(false);
  }
});

it("a baseline younger than a day is still learning", () => {
  const { baseline, at } = baselineOf();
  expect(baseline.learning("program node")).toBe(true);
  baseline.feed("program node", { networks: ["AS64500"] });
  at(DAY - 1);
  expect(baseline.learning("program node")).toBe(true);
  // What it reaches does not make it older.
  baseline.feed("program node", { networks: ["AS64501"] });
  at(DAY);
  expect(baseline.learning("program node")).toBe(false);
  expect(baseline.learning("program python3")).toBe(true);
});

it("a program has its own set, and runs and terminals share their project's", () => {
  const feeds = {
    runs: new Map([
      ["run-1", { cwd: "/work/site" }],
      ["run-2", { cwd: "/work/site/" }],
      ["run-3", { cwd: "/work/shop" }],
    ]),
    tabs: new Map([["t-1", { cwd: "/work/site" }]]),
  };
  const run = (runId: string, agent: string) =>
    ({ kind: "run", runId, agent, sessionId: "s" }) as const;
  const site = setOf(run("run-1", "claude"), feeds);
  expect(site).toBe("project /work/site");
  // Two runs in one project, of two agents, read one set; a terminal tab there reads it too.
  expect(setOf(run("run-2", "codex"), feeds)).toBe(site);
  expect(setOf({ kind: "terminal", session: "t-1", title: "zsh" }, feeds)).toBe(site);
  // The same agent's run in another project reads another, and the agent itself its own.
  expect(setOf(run("run-3", "claude"), feeds)).toBe("project /work/shop");
  expect(setOf({ kind: "agent", program: "claude", pid: 712 }, feeds)).toBe("program claude");
  expect(setOf({ kind: "app", name: "Engine" }, feeds)).toBe("program Engine");
  expect(setOf({ kind: "system" }, feeds)).toBe("system");
  expect(setOf({ kind: "unknown" }, feeds)).toBe("unknown");

  const { baseline } = baselineOf();
  baseline.feed(site, { networks: ["AS64500"] });
  expect(baseline.usual(setOf(run("run-2", "codex"), feeds), "networks", "AS64500")).toBe(true);
  expect(baseline.usual(setOf(run("run-3", "claude"), feeds), "networks", "AS64500")).toBe(false);
  expect(baseline.usual("program claude", "networks", "AS64500")).toBe(false);
});
