// @vitest-environment jsdom
// Eris speaks up as the profile says, and shows what waits for the person (ADR 0502).
import type { BridgeEvent, NotifyLevel, RoutineHeld, RoutineRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import type { ShellCtx } from "../shell/context";
import { type DeskState, emptyState, Store } from "../shell/state";
import type { Helper } from "./delegation";
import { labelOf, poseOf } from "./label";
import { mountSpeakUp } from "./speak-up";

const RUN: RoutineRun = {
  runId: "r-1",
  routineId: "morning",
  name: "Morning brief",
  start: "time",
  state: "done",
  startedAt: "2026-12-14T00:00:00Z",
  endedAt: "2026-12-14T00:01:00Z",
  answer: "Two meetings today.",
  calls: 2,
  did: [],
  waits: [],
};
const HELD: RoutineHeld = {
  heldId: "h-1",
  routineId: "morning",
  runId: "r-1",
  command: "endue.mail.send",
  title: "Send mail",
  args: {},
  heldAt: "2026-12-14T00:00:30Z",
  lapsesAt: "2026-12-15T00:00:30Z",
  state: "waiting",
};

type Manner = ModeEris["manner"];

function desk(
  manner: Partial<Manner> = {},
  settings: Record<string, unknown> = {},
  options: { briefingDue?: () => boolean } = {},
) {
  const store = new Store(emptyState("en"));
  const eris: ModeEris = {
    scope: { folders: [], calendar: false, mail: false, mic: "off" },
    manner: { interrupt: "attention-only", voice: false, greeting: "", ...manner },
  };
  store.set({ modes: [baseMode({ eris })], modeId: "base" });
  const values = new Map(Object.entries(settings));
  const changes = new Set<(keys: string[]) => void>();
  const kept = new Map<string, unknown>();
  let wall = new Date(2026, 11, 14, 8).getTime();
  const listeners = new Set<(event: BridgeEvent) => void>();
  const said: string[] = [];
  const ctx = {
    store,
    tr: () => "Eris",
    wall: () => wall,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: {
      settings: {
        get: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
        onChange: (listener: (keys: string[]) => void) => {
          changes.add(listener);
          return () => changes.delete(listener);
        },
      },
    },
  } as unknown as ShellCtx;
  const core = {
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    call: vi.fn(async (method: string) => {
      if (method === "routines.list") return { routines: [], held: [] };
      throw new Error(`${method} is not here`);
    }),
  };
  const aloud = vi.fn((_text: string, _lang: string) => null);
  const off = mountSpeakUp(ctx, core as never, { doc: document, speak: aloud, ...options });
  return {
    store,
    ctx,
    said,
    aloud,
    kept,
    off,
    emit: (data: { run?: RoutineRun; held?: RoutineHeld }) => {
      const event = { event: "routines.changed", data: { routineId: "morning", ...data } };
      for (const listener of listeners) listener(event as BridgeEvent);
    },
    set: (key: string, value: unknown) => {
      values.set(key, value);
      for (const listener of changes) listener([key]);
    },
    nextDay: () => {
      wall += 24 * 3600_000;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const helper = (id: string, state: Helper["state"]) =>
  ({
    id,
    name: "Mira",
    state,
    batch: "b",
    source: "local",
    agent: "mira",
    task: "t",
    text: "",
  }) as Helper;
const withHelpers = (s: DeskState, helpers: Helper[]) => ({ ...s, helpers });

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});

describe("speaking up", () => {
  it("what waits on the person puts her in the heads-up pose, with how many", async () => {
    const d = desk();
    offs.push(d.off);
    await settle();
    expect(poseOf(d.ctx)).toEqual({ state: "idle", waiting: 0 });
    d.emit({ held: HELD });
    d.emit({ run: { ...RUN, runId: "r-2", state: "failed" } });
    d.store.set((s) => withHelpers(s, [helper("w-1", "needs_input"), helper("w-2", "running")]));
    expect(poseOf(d.ctx)).toEqual({ state: "heads-up", waiting: 3 });
    expect(labelOf(d.ctx, "heads-up", "")).toContain("3");
    // While she works, her own state shows; the count stays.
    d.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    expect(poseOf(d.ctx)).toEqual({ state: "thinking", waiting: 3 });
    d.store.set((s) => ({ eris: { ...s.eris, state: "idle" } }));
    d.emit({ held: { ...HELD, state: "approved", ok: true } });
    expect(poseOf(d.ctx).waiting).toBe(2);
  });

  it("she speaks first as the profile's interrupt says", async () => {
    const quiet = desk({ interrupt: "none" });
    offs.push(quiet.off);
    quiet.emit({ held: HELD });
    quiet.emit({ run: RUN });
    expect(quiet.said).toEqual([]);
    expect(poseOf(quiet.ctx).waiting).toBe(1);

    const attention = desk({ interrupt: "attention-only" });
    offs.push(attention.off);
    attention.emit({ held: HELD });
    attention.emit({ run: RUN });
    attention.emit({ run: { ...RUN, runId: "r-2", state: "failed" } });
    attention.store.set((s) => withHelpers(s, [helper("w-1", "needs_input")]));
    // A held call and a helper's input are her questions (ADR 0621): listed here, not said.
    expect(poseOf(attention.ctx).waiting).toBe(3);
    expect(attention.said).toHaveLength(1);
    expect(attention.said[0]).toContain("Morning brief");
    expect(attention.said.join(" ")).not.toContain("Send mail");
    expect(attention.said.join(" ")).not.toContain("Mira");

    const all = desk({ interrupt: "all" });
    offs.push(all.off);
    all.emit({ run: RUN });
    all.store.set((s) => withHelpers(s, [helper("w-1", "done")]));
    expect(all.said).toHaveLength(2);
    expect(all.said[0]).toContain("Morning brief");
  });

  it("do-not-disturb holds her lines, and she says what waits when it ends", async () => {
    const allows: NotifyLevel[] = ["error"];
    const d = desk(
      { interrupt: "all" },
      { "desk.notify.dnd": true, "desk.notify.dnd-allows": allows },
    );
    offs.push(d.off);
    d.emit({ held: HELD });
    d.emit({ run: RUN });
    expect(d.said).toEqual([]);
    d.set("desk.notify.dnd-allows", ["warning", "error"]);
    d.emit({ run: { ...RUN, runId: "r-3", state: "failed" } });
    expect(d.said).toHaveLength(1);
    d.set("desk.notify.dnd", false);
    await settle();
    expect(d.said).toHaveLength(2);
    // The held call is her question to ask, not a line held here (ADR 0621).
    expect(d.said[1]).not.toContain("Send mail");
    expect(d.said[1]).toContain("Morning brief");
  });

  it("she greets once at the first show of a day, aloud only when her voice is on", async () => {
    const d = desk({ greeting: "Good morning.", voice: true });
    offs.push(d.off);
    await settle();
    expect(d.said).toEqual(["Good morning."]);
    expect(d.aloud).toHaveBeenCalledWith("Good morning.", "en");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(d.said).toEqual(["Good morning."]);
    d.nextDay();
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(d.said).toEqual(["Good morning.", "Good morning."]);

    const silent = desk({ greeting: "Focus time.", voice: false });
    offs.push(silent.off);
    await settle();
    expect(silent.said).toEqual(["Focus time."]);
    expect(silent.aloud).not.toHaveBeenCalled();
  });

  it("the day's greeting waits for the briefing when it is due (ADR 0626)", async () => {
    let due = true;
    const d = desk({ greeting: "Good morning." }, {}, { briefingDue: () => due });
    offs.push(d.off);
    await settle();
    // The briefing opens with the greeting; it is not said on its own as well.
    expect(d.said).toEqual([]);
    due = false;
    d.nextDay();
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(d.said).toEqual(["Good morning."]);
  });
});
