// The work in a desktop, as its segment says it (issue 1774): which lines of her work and which
// agents count in which desktop, who works there, how much waits, and the dots and words for it.
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { helper, row, task, win } from "../islands/fixtures";
import type { DeskState } from "../shell/state";
import { emptyState } from "../shell/state";
import { hasWork, workDots, workIn, workWords } from "./work";

/** A desk of desktops "1" and "2" with `windows` in each, and the lines that own some of them. */
function desk(windows: Record<string, string[]>, owned: Record<string, number> = {}): DeskState {
  const s = emptyState("en");
  return {
    ...s,
    wm: {
      ...s.wm,
      here: "1",
      desktops: [
        { id: "1", name: "1" },
        { id: "2", name: "Release" },
      ],
      windows: Object.fromEntries(
        Object.entries(windows).map(([d, ids]) => [d, ids.map((id) => win(id))]),
      ),
    },
    islands: {
      ...s.islands,
      owned: Object.fromEntries(Object.entries(owned).map(([id, line]) => [id, { line }])),
    },
  };
}

const tr = (key: string, vars?: Record<string, string | number>) =>
  key === "taskCount" ? `${vars?.n} at work` : `${vars?.n} need you`;

describe("the work in a desktop", () => {
  it("counts a line of her work in the desktop its windows are in, and in no other", () => {
    const s = {
      ...desk({ "1": ["notes"], "2": ["browser"] }, { browser: 1 }),
      erisTasks: [task(1, [row("browser")])],
    };
    expect(workIn(s, "2")).toEqual({
      waiting: 0,
      working: [{ key: "eris", who: "eris", name: "Eris" }],
    });
    expect(workIn(s, "1")).toEqual({ waiting: 0, working: [] });
    expect(hasWork(workIn(s, "2"))).toBe(true);
    expect(hasWork(workIn(s, "1"))).toBe(false);
  });

  it("counts a line with no window where its island lies", () => {
    const base = desk({ "1": ["notes"], "2": [] });
    const s = {
      ...base,
      islands: {
        ...base.islands,
        places: { 1: { desktop: "2", slot: 1, x: 0, y: 0, w: 400, h: 300 } },
      },
      erisTasks: [task(1, [row("browser")])],
    };
    expect(workIn(s, "2").working).toEqual([{ key: "eris", who: "eris", name: "Eris" }]);
    expect(workIn(s, "1").working).toEqual([]);
  });

  it("a line that waits for the person counts as waiting, and she is not at work on it", () => {
    const s = {
      ...desk({ "1": ["notes"], "2": ["browser"] }, { browser: 1 }),
      erisTasks: [task(1, [row("browser", "needs")], { state: "waiting" })],
    };
    expect(workIn(s, "2")).toEqual({ waiting: 1, working: [] });
  });

  it("busy handed work counts as its agent at work, each agent once, after her", () => {
    const s = {
      ...desk({ "1": ["notes"], "2": ["browser", "terminal"] }, { browser: 1, terminal: 2 }),
      erisTasks: [
        task(1, [row("browser")], { batches: ["b1"] }),
        task(2, [row("terminal", "done")], { state: "done", endedAt: 500, batches: ["b2"] }),
      ],
      helpers: [
        helper("h1", { batch: "b1" }),
        helper("h2", { batch: "b2" }),
        helper("h3", { batch: "b2", agent: "codex", name: "Codex" }),
      ],
    };
    expect(workIn(s, "2")).toEqual({
      waiting: 0,
      working: [
        { key: "eris", who: "eris", name: "Eris" },
        { key: "local:claude", who: "agent", name: "Claude Code" },
        { key: "local:codex", who: "agent", name: "Codex" },
      ],
    });
  });

  it("handed work that asks the person counts as waiting", () => {
    const s = {
      ...desk({ "1": [], "2": ["terminal"] }, { terminal: 1 }),
      erisTasks: [
        task(1, [row("terminal", "done")], { state: "done", endedAt: 5, batches: ["b1"] }),
      ],
      helpers: [helper("h1", { waiting: "approval" })],
    };
    expect(workIn(s, "2")).toEqual({ waiting: 1, working: [] });
  });

  it("an agent at work on its own counts where its window is", () => {
    const run = { id: "r1", agent: "codex", state: "running" } as unknown as LocalAgentRun;
    const s = {
      ...desk({ "1": ["notes"], "2": ["local:codex"] }),
      localAgents: [{ id: "codex", name: "Codex" } as unknown as LocalAgent],
      localRuns: [run],
    };
    expect(workIn(s, "2")).toEqual({
      waiting: 0,
      working: [{ key: "local:codex", who: "agent", name: "Codex" }],
    });
    expect(workIn(s, "1").working).toEqual([]);
    // Once its run ends it works no more.
    expect(workIn({ ...s, localRuns: [{ ...run, state: "done" } as LocalAgentRun] }, "2")).toEqual({
      waiting: 0,
      working: [],
    });
  });

  it("a line the person put away and ended work count nowhere", () => {
    const base = desk({ "1": [], "2": ["browser", "terminal"] }, { browser: 1, terminal: 2 });
    const s = {
      ...base,
      islands: { ...base.islands, gone: [1] },
      erisTasks: [
        task(1, [row("browser")]),
        task(2, [row("terminal", "done")], { state: "done", endedAt: 5 }),
      ],
    };
    expect(workIn(s, "2")).toEqual({ waiting: 0, working: [] });
  });

  it("draws the warning dot first and three dots at most", () => {
    const who = (key: string, eris = false) => ({
      key,
      who: eris ? ("eris" as const) : ("agent" as const),
      name: key,
    });
    expect(workDots({ waiting: 0, working: [] })).toEqual([]);
    expect(workDots({ waiting: 2, working: [who("eris", true), who("a")] })).toEqual([
      "you",
      "eris",
      "agent",
    ]);
    expect(workDots({ waiting: 1, working: [who("eris", true), who("a"), who("b")] })).toEqual([
      "you",
      "eris",
      "agent",
    ]);
    expect(workDots({ waiting: 0, working: [who("a"), who("b"), who("c"), who("d")] })).toEqual([
      "agent",
      "agent",
      "agent",
    ]);
  });

  it("says how much is at work and how much waits, in the task panel's words", () => {
    const who = { key: "eris", who: "eris" as const, name: "Eris" };
    expect(workWords(tr, { waiting: 0, working: [] })).toBe("");
    expect(workWords(tr, { waiting: 0, working: [who] })).toBe("1 at work");
    expect(workWords(tr, { waiting: 2, working: [] })).toBe("2 need you");
    expect(workWords(tr, { waiting: 1, working: [who, { ...who, key: "a" }] })).toBe(
      "2 at work · 1 need you",
    );
  });
});
