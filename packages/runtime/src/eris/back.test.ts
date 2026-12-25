// Back at the desk (ADR 0812): one card of hers a little after the desk starts again, and
// "continue" picking up what the stop cut short. Nothing runs again by itself (ADR 0507).
import { describe, expect, it, vi } from "vitest";
import type { CutTurn } from "../bridge/types";
import { CARD } from "../eris-card/commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { CONTINUE, mountBack, SEEN_KEY, TOLD_KEY } from "./back";
import { CUT_TOLD } from "./cut-turn";
import { RUN_AGAIN } from "./delegation-store";
import { useLines } from "./lines";
import { answerOffer } from "./offer";

const WALL = Date.parse("2026-12-19T09:02:00");
const HOUR = 3600_000;

interface Setup {
  seen?: { at: number; version?: string };
  version?: string;
  cut?: CutTurn | null;
  runs?: object[];
  events?: object[];
  calendar?: boolean;
  shown?: boolean;
  told?: string[];
}

function desk(setup: Setup = {}) {
  const store = new Store(emptyState("en"));
  const storage = new Map<string, unknown>();
  if (setup.seen) storage.set(SEEN_KEY, setup.seen);
  if (setup.told) storage.set(TOLD_KEY, setup.told);
  const say = vi.fn();
  const notify = vi.fn();
  const ran: [string, unknown][] = [];
  const defined = new Map<string, { run(args: unknown, from: object): unknown }>();
  const ctx = {
    store,
    wall: () => WALL,
    eris: { say },
    bridge: {
      brain: { kept: { cutTurn: async () => setup.cut ?? null } },
      storage: {
        get: async (key: string) => storage.get(key),
        set: async (key: string, value: unknown) => void storage.set(key, value),
      },
    },
    runtime: {
      notify,
      commands: {
        define(id: string, spec: { run(args: unknown, from: object): unknown }) {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
        async run(id: string, args?: unknown) {
          ran.push([id, args]);
          return id === CARD ? { shown: setup.shown ?? true } : {};
        },
      },
    },
  } as unknown as ShellCtx;
  const core = {
    async call(method: string, params: { query?: { kinds?: string[] } }) {
      if (method === "update.status") {
        if (!setup.version) throw new Error("no updater");
        return { current: { version: setup.version } };
      }
      if (method === "perm.query") return { grants: setup.calendar ? [{ id: "g1" }] : [] };
      if (method === "data.query") {
        const kind = params.query?.kinds?.[0];
        return { items: kind === "run" ? (setup.runs ?? []) : (setup.events ?? []) };
      }
      throw new Error(`unexpected ${method}`);
    },
  };
  const off = mountBack(ctx, core as never, {
    ready: Promise.resolve(),
    after: 0,
    every: 3_600_000,
    speak: () => null,
  });
  const card = () => ran.find(([id]) => id === CARD)?.[1] as { title: string; text: string };
  return { ctx, store, storage, say, notify, ran, defined, off, card };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("back at the desk", () => {
  it("keeps when the desk was last seen and its version", async () => {
    const d = desk({ version: "0.8.0" });
    await settle();
    expect(d.storage.get(SEEN_KEY)).toEqual({ at: WALL, version: "0.8.0" });
    expect(d.card()).toBeUndefined();
    d.off();
  });

  it("shows what ended while away and the next event, without asking for the calendar", async () => {
    const d = desk({
      seen: { at: WALL - 10 * HOUR, version: "0.7.0" },
      version: "0.8.0",
      runs: [{ kind: "run", title: "Fix the tests", state: "done", endedAt: "x" }],
      events: [{ kind: "event", title: "Standup", start: new Date(WALL + HOUR).toISOString() }],
      calendar: true,
    });
    await settle();
    expect(d.card().title).toBe("Now on 0.8.0");
    expect(d.card().text).toContain("**Done** Fix the tests");
    expect(d.card().text).toContain("Standup · in 60 min");
    expect(d.say).toHaveBeenCalledWith("I'm on 0.8.0 now.");
    d.off();
  });

  it("leaves the calendar out where reading it was never allowed", async () => {
    const d = desk({
      seen: { at: WALL - HOUR, version: "0.7.0" },
      version: "0.8.0",
      events: [{ kind: "event", title: "Standup", start: new Date(WALL + HOUR).toISOString() }],
    });
    await settle();
    expect(d.card().text).not.toContain("Standup");
    d.off();
  });

  it("offers to pick up what the stop cut short, and runs it only on a yes", async () => {
    const cut = { turnId: "t1", asked: "Summarise the report", done: ["Read it"] };
    const d = desk({ seen: { at: WALL - HOUR }, cut });
    d.store.set({
      helpers: [
        {
          id: "b1-1",
          batch: "b1",
          source: "local",
          agent: "codex",
          name: "Codex",
          task: "Fix tests",
          state: "interrupted",
          text: "",
        },
        {
          id: "b0-1",
          batch: "b0",
          source: "local",
          agent: "codex",
          name: "Codex",
          task: "Old one",
          state: "interrupted",
          text: "",
        },
      ] as never,
    });
    d.storage.set(TOLD_KEY, ["b0-1"]);
    const lines: string[] = [];
    useLines(d.store, async (text) => void lines.push(text));
    await settle();
    expect(d.card().text).toContain("“Summarise the report”, after Read it");
    expect(d.card().text).toContain("**Stopped** Fix tests");
    expect(d.card().text).not.toContain("Old one");
    expect(d.storage.get(CUT_TOLD)).toBe("t1");
    expect(d.storage.get(TOLD_KEY)).toEqual(["b0-1", "b1-1"]);
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.ran.filter(([id]) => id === RUN_AGAIN)).toEqual([]);

    await answerOffer(d.ctx, "continue, please");
    await settle();
    expect(d.ran.filter(([id]) => id === RUN_AGAIN)).toEqual([[RUN_AGAIN, { id: "b1-1" }]]);
    expect(lines).toEqual([
      "Pick up “Summarise the report” where it stopped. Already done: Read it.",
    ]);
    // Once picked up, there is nothing more to continue.
    expect(await d.defined.get(CONTINUE)?.run(undefined, {})).toMatchObject({ picked: false });
    d.off();
  });

  it("tells the cut turn on its notice while her card cannot show", async () => {
    const cut = { turnId: "t2", asked: "check my mail", done: [] };
    const d = desk({ seen: { at: WALL - HOUR }, cut, shown: false });
    await settle();
    expect(d.notify).toHaveBeenCalledTimes(1);
    expect(d.storage.get(CUT_TOLD)).toBe("t2");
    d.off();
  });

  it("says nothing of a cut turn already told", async () => {
    const cut = { turnId: "t3", asked: "check my mail", done: [] };
    const d = desk({ seen: { at: WALL - HOUR }, cut });
    d.storage.set(CUT_TOLD, "t3");
    await settle();
    expect(d.card()).toBeUndefined();
    d.off();
  });
});
