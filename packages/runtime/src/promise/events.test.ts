// Acceptance tests of #1315 (JV-18): what a promise that waits for something watches.
import type { AttentionState, RunItem } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Attention } from "../attention/state";
import { Book } from "./book";
import { type EventDeps, Watchers } from "./events";
import type { PledgeEvent } from "./types";

const T0 = Date.parse("2026-12-14T05:00:00Z");
const state = (active: string[], unknown: string[] = []): AttentionState =>
  ({
    active,
    unknown,
    voice: active.length === 0,
    hud: true,
    listen: true,
    since: "",
  }) as AttentionState;
const run = (id: string, over: Partial<RunItem> = {}): RunItem => ({
  id,
  source: { connector: "desk", instance: "default" },
  kind: "run",
  title: "cargo build",
  updatedAt: "2026-12-14T05:00:00Z",
  agent: "claude-code",
  state: "running",
  startedAt: "2026-12-14T04:50:00Z",
  ...over,
});

function rig(over: Partial<EventDeps> = {}) {
  const attention = new Attention();
  attention.take(state([]));
  const book = new Book();
  let wall = T0;
  let runs: RunItem[] = [];
  const looks: (() => void)[] = [];
  const lock = new Set<(locked: boolean) => void>();
  const files = new Map<string, (path: string) => void>();
  const deps: EventDeps = {
    attention,
    locked: (listener) => {
      lock.add(listener);
      return () => lock.delete(listener);
    },
    runs: async () => runs,
    meetingEnd: async () => undefined,
    watch: async (path, created) => {
      files.set(path, created);
      return () => files.delete(path);
    },
    every: (_ms, look) => {
      looks.push(look);
      return () => {};
    },
    now: () => wall,
    ...over,
  };
  const add = (on: PledgeEvent, extra: Record<string, string> = {}) =>
    book.add({ kind: "reminder", about: "", lang: "ko", on, ...extra }, wall);
  const watchers = new Watchers(book, deps);
  book.onChange(() => watchers.sync());
  return {
    attention,
    book,
    add,
    watchers,
    files,
    setRuns: (next: RunItem[]) => {
      runs = next;
    },
    tick: async () => {
      for (const look of looks) look();
      await new Promise((r) => setTimeout(r, 0));
    },
    lock: (locked: boolean) => {
      for (const l of lock) l(locked);
    },
    later: (ms: number) => {
      wall += ms;
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("what a promise waits for", () => {
  it("a meeting's end is the meeting signal going off after the promise; where it is unknown, the end of the calendar event in progress", async () => {
    const r = rig();
    const p = r.add("meeting-end");
    r.attention.take(state(["meeting"]));
    expect(r.book.due(T0)).toEqual([]);
    r.later(30 * 60_000);
    r.attention.take(state([]));
    expect(r.book.due(T0 + 30 * 60_000).map((d) => d.id)).toEqual([p.id]);

    const end = T0 + 45 * 60_000;
    const blind = rig({ meetingEnd: async () => end });
    blind.attention.take(state([], ["meeting"]));
    const q = blind.add("meeting-end");
    await settle();
    expect(blind.book.get(q.id)?.at).toBe(end);
  });

  it("the person's return is idle, away or a locked screen, then its end", async () => {
    const r = rig();
    await settle();
    const p = r.add("back");
    r.attention.take(state(["typing"]));
    r.attention.take(state([]));
    expect(r.book.get(p.id)?.at).toBeUndefined();
    r.attention.take(state(["idle"]));
    r.later(20 * 60_000);
    r.attention.take(state([]));
    expect(r.book.get(p.id)?.at).toBe(T0 + 20 * 60_000);

    const q = r.add("back");
    r.lock(true);
    r.lock(false);
    expect(r.book.get(q.id)?.at).toBe(T0 + 20 * 60_000);
    // Away (JV-13a) counts as leaving too.
    const s = r.add("back");
    r.attention.take(state(["away"]));
    r.attention.take(state([]));
    expect(r.book.get(s.id)?.at).toBeDefined();
  });

  it("a run's end: the runs going on when it was made, matching its words, have all ended", async () => {
    const r = rig();
    r.setRuns([run("r1"), run("r2", { title: "write the docs", agent: "codex" })]);
    const build = r.add("run-end", { match: "build" });
    const any = r.add("run-end");
    await settle();
    expect(r.book.get(build.id)?.runs).toEqual(["r1"]);
    expect(r.book.get(any.id)?.runs).toEqual(["r1", "r2"]);
    r.setRuns([run("r1", { state: "done", endedAt: "2026-12-14T05:05:00Z" }), run("r2")]);
    await r.tick();
    expect(r.book.get(build.id)?.at).toBeDefined();
    expect(r.book.get(any.id)?.at).toBeUndefined();
    r.setRuns([run("r2", { state: "failed", endedAt: "2026-12-14T05:06:00Z" })]);
    await r.tick();
    expect(r.book.get(any.id)?.at).toBeDefined();

    // With none going on, the next run that ends.
    const next = rig();
    const p = next.add("run-end");
    await settle();
    expect(next.book.get(p.id)?.runs).toEqual([]);
    next.setRuns([run("r9", { state: "done", endedAt: "2026-12-14T05:01:00Z" })]);
    await next.tick();
    expect(next.book.get(p.id)?.at).toBeDefined();
  });

  it("a file appears: a created path under the watched folder, after fs:read is allowed", async () => {
    const r = rig();
    const p = r.add("file", { path: "/Users/me/Downloads", match: "invoice" });
    await settle();
    const created = r.files.get("/Users/me/Downloads");
    created?.("/Users/me/Downloads/notes.txt");
    expect(r.book.get(p.id)?.at).toBeUndefined();
    created?.("/Users/me/Downloads/Invoice-12.pdf");
    expect(r.book.get(p.id)?.at).toBeDefined();

    // Refused: nothing is watched, and the promise still waits to be cancelled.
    const refused = rig({ watch: async () => undefined });
    const q = refused.add("file", { path: "/tmp/x" });
    await settle();
    expect(refused.book.get(q.id)?.state).toBe("waiting");
    refused.book.cancel(q.id);
    expect(refused.files.size).toBe(0);
  });
});
