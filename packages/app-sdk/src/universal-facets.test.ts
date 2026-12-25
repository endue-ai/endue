import type { UniversalEntry, UniversalFacet } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FacetState, facetLoader, facetValue, type Shown } from "./universal-facets";

const NOW = Date.parse("2026-11-05T10:00:00Z");

/** A loader over a recording bridge whose answers come from `answer`. */
function loader(
  facets: UniversalFacet[],
  answer: (command: string, args: Record<string, unknown>) => unknown,
) {
  const calls: { command: string; args: Record<string, unknown> }[] = [];
  const states: FacetState[] = [];
  let hidden = false;
  const facetsOf = facetLoader(facets, {
    run: async (command, args) => {
      calls.push({ command, args });
      return answer(command, args);
    },
    publish: (state) => states.push(state),
    now: () => Date.now(),
    zone: "UTC",
    hidden: () => hidden,
  });
  return {
    facets: facetsOf,
    calls,
    states,
    last: () => states.at(-1),
    hide(value: boolean) {
      hidden = value;
    },
  };
}

const shown = (entry: UniversalEntry): Shown => ({ key: String(entry.id), entry });
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("facets", () => {
  it("asks a facet's command with the entry's fields", async () => {
    const tokens: UniversalFacet = {
      id: "tokens",
      title: "Tokens",
      command: "example.usage",
      args: { from: "{yesterday}", to: "{tomorrow}", agent: "{agent}" },
      entries: "accounts.rows",
      where: [{ field: "session", op: "eq", value: "{session}" }],
      map: { value: ["input", "output"] },
      aggregate: "sum",
    };
    const ports: UniversalFacet = {
      id: "ports",
      title: "Ports",
      command: "example.ports",
      args: { run: "{id}" },
      entries: "listeners",
      map: { value: "port" },
    };
    const limit: UniversalFacet = {
      id: "limit",
      title: "Limit",
      command: "example.left",
      entries: "accounts.windows",
      map: { value: "usedPercent" },
      aggregate: "max",
      full: 100,
    };
    const latest: UniversalFacet = {
      id: "latest",
      title: "Latest",
      command: "example.left",
      entries: "accounts.windows",
      map: { value: "usedPercent", start: "at" },
      aggregate: "latest",
    };
    const answers: Record<string, unknown> = {
      "example.usage": {
        accounts: [
          {
            rows: [
              { session: "s1", input: 10, output: 5 },
              { session: "s2", input: 99, output: 1 },
            ],
          },
          { rows: [{ session: "s1", input: 1, output: 2 }] },
        ],
      },
      "example.ports": { listeners: [{ port: 3000 }, { port: 5173 }, { port: 3000 }] },
      "example.left": {
        accounts: [
          { windows: [{ usedPercent: 40, at: "2026-11-05T09:00:00Z" }] },
          {
            windows: [
              { usedPercent: 72, at: "2026-11-05T08:00:00Z" },
              { usedPercent: 12, at: "2026-11-05T09:30:00Z" },
            ],
          },
        ],
      },
    };
    const { facets, calls, last } = loader(
      [tokens, ports, limit, latest],
      (command) => answers[command],
    );
    facets.view([shown({ id: "r1", session: "s1", agent: "codex" })]);
    await settle();

    expect(calls.find((c) => c.command === "example.usage")?.args).toEqual({
      from: "2026-11-04T00:00:00+00:00",
      to: "2026-11-06T00:00:00+00:00",
      agent: "codex",
    });
    expect(calls.find((c) => c.command === "example.ports")?.args).toEqual({ run: "r1" });
    // Two facets asking the same command with the same args make one call.
    expect(calls.filter((c) => c.command === "example.left")).toHaveLength(1);
    const found = new Map(
      last()
        ?.values.get("r1")
        ?.map((v) => [v.id, v]),
    );
    expect(found.get("tokens")).toMatchObject({ count: 2, value: 18 });
    expect(found.get("ports")).toMatchObject({ count: 3, value: 3, values: ["3000", "5173"] });
    expect(found.get("limit")).toMatchObject({ count: 3, value: 72 });
    expect(found.get("latest")).toMatchObject({ value: 12 });
    expect(last()?.off).toEqual([]);
  });

  it("leaves out a facet whose source is off", async () => {
    const facet = (id: string): UniversalFacet => ({
      id,
      title: id,
      command: `example.${id}`,
      args: { run: "{id}" },
    });
    const failure = (code: string) => Object.assign(new Error(code), { code });
    const { facets, calls, last } = loader(
      [facet("missing"), facet("refused"), facet("unsupported"), facet("there")],
      (command) => {
        if (command === "example.missing") throw failure("unknown_command");
        if (command === "example.refused") throw failure("permission_denied");
        if (command === "example.unsupported") return { unsupported: true };
        return [{ title: "one" }];
      },
    );
    facets.view(Array.from({ length: 5 }, (_, i) => shown({ id: `r${i}` })));
    await settle();

    expect(last()?.off.slice().sort()).toEqual(["missing", "refused", "unsupported"]);
    for (const [, values] of last()?.values ?? [])
      expect(values.map((v) => v.id)).toEqual(["there"]);
    // Once off, a facet is asked no more, however many entries come into view.
    const before = calls.filter((c) => c.command !== "example.there").length;
    facets.view(Array.from({ length: 9 }, (_, i) => shown({ id: `n${i}` })));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls.filter((c) => c.command !== "example.there")).toHaveLength(before);
  });

  it("asks only for the entries in view", async () => {
    const facet: UniversalFacet = {
      id: "ports",
      title: "Ports",
      command: "example.ports",
      args: { run: "{id}" },
    };
    const { facets, calls, hide } = loader([facet], () => []);
    const all = Array.from({ length: 500 }, (_, i) => shown({ id: `r${i}` }));
    facets.view(all.slice(100, 112));
    await settle();
    expect(calls.map((c) => c.args.run)).toEqual(all.slice(100, 112).map((s) => s.key));

    calls.length = 0;
    hide(true);
    facets.view(all.slice(200, 212));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toEqual([]);

    hide(false);
    facets.wake();
    await settle();
    expect(calls.map((c) => c.args.run)).toEqual(all.slice(200, 212).map((s) => s.key));
  });

  it("refreshes on a change event, else every refresh seconds", async () => {
    const facet: UniversalFacet = {
      id: "tokens",
      title: "Tokens",
      command: "example.usage",
      args: { session: "{session}" },
      changed: { event: "example.usage.changed", ids: "runs" },
    };
    const { facets, calls } = loader([facet], () => []);
    const a = shown({ id: "a", session: "s1" });
    const b = shown({ id: "b", session: "s2" });
    facets.view([a, b]);
    await settle();
    expect(calls).toHaveLength(2);

    // An event that names an entry asks for it again at once, within the same frame.
    facets.event("example.usage.changed", { runs: ["b"] });
    expect(calls.map((c) => c.args.session)).toEqual(["s1", "s2", "s2"]);
    facets.event("example.other", { runs: ["a"] });
    expect(calls).toHaveLength(3);

    // An entry whose own fields change is asked again at once too.
    facets.view([a, shown({ id: "b", session: "s3" })]);
    await settle();
    expect(calls.at(-1)?.args.session).toBe("s3");

    // Otherwise every 10 seconds of the clock, and not sooner.
    calls.length = 0;
    await vi.advanceTimersByTimeAsync(9_000);
    expect(calls.map((c) => c.args.session)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls.map((c) => c.args.session).sort()).toEqual(["s1", "s3"]);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(4);
  });

  it("keeps only the items that match the entry and reads text from the answer", () => {
    const facet: UniversalFacet = {
      id: "changes",
      title: "Changes",
      command: "example.git",
      entries: "files",
      where: [{ field: "staged", op: "eq", value: "{staged}" }],
      map: { title: "path" },
    };
    const found = facetValue(
      facet,
      {
        files: [
          { path: "a.ts", staged: true },
          { path: "b.ts", staged: false },
        ],
        added: 4,
      },
      { id: "r1", staged: true },
    );
    expect(found).toMatchObject({ count: 1, value: 1, answer: { added: 4 } });
    expect(found.items.map((i) => i.title)).toEqual(["a.ts"]);
  });
});
