// @vitest-environment jsdom
// Her threads that leave the desk (ADR 0790): which go to a window popped out of the desk or to
// another app's window, how calm they are there, and what the page tells the shell and hears back.
import { beforeEach, describe, expect, it } from "vitest";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { type DeskState, emptyState, Store } from "../shell/state";
import {
  mountOutside,
  OUTSIDE_MOST,
  OUTSIDE_MOVING,
  type OutsideEnd,
  type OutsideHost,
  type OutsideReport,
  outsideOf,
} from "./outside-threads";
import { earlierReads } from "./thread-ticks";
import type { PlacedThread } from "./threads";
import { THREADS_INTENSITY, THREADS_OUTSIDE, THREADS_SETTINGS } from "./threads-settings";

const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "1:app:os:com.apple.mail",
  task: 1,
  place: "app:os:com.apple.mail",
  kind: "app",
  name: "Mail",
  os: "com.apple.mail",
  colour: "gold",
  phase: "on",
  since: 0,
  level: 1,
  calls: 1,
  lead: true,
  windows: [],
  ...more,
});

/** A desk whose Files window `w9` was popped out of the canvas, to 100,80 on the screen. */
function deskWithOut(): DeskState {
  const s = emptyState("en");
  const out = { x: 100, y: 80, w: 640, h: 400 };
  const placed = { id: "w9", app: "endue.files", x: 0, y: 0, w: 9, h: 9, pinned: false, out };
  const layout = {
    surfaces: [placed],
    eris: null,
    rail: { visible: true },
    drawer: { visible: false },
  };
  return { ...s, wm: { ...s.wm, layouts: { [s.wm.here]: layout } } } as DeskState;
}

describe("which threads leave the desk", () => {
  it("one to a Mac app goes there, calm: its rim at most half lit", () => {
    const s = emptyState("en");
    const mail = thread();
    const pages = thread({ id: "1:app:os:#31", os: undefined, osWindow: 31, colour: "amber" });
    expect(outsideOf(s, [mail, pages], "rich", true)).toEqual([
      { id: mail.id, colour: "gold", level: OUTSIDE_MOST, app: "com.apple.mail" },
      { id: pages.id, colour: "amber", level: OUTSIDE_MOST, window: 31 },
    ]);
    expect(OUTSIDE_MOST).toBe(0.5);
    const faint = thread({ level: 0.3 });
    expect(outsideOf(s, [faint], "rich", true)[0]?.level).toBe(0.3);
  });

  it("one to a window popped out of the desk goes to where the desk put it", () => {
    const s = deskWithOut();
    const files = thread({
      id: "1:app:endue.files",
      place: "app:endue.files",
      provider: "endue.files",
      os: undefined,
      name: "Files",
    });
    expect(outsideOf(s, [files], "calm", true)).toEqual([
      {
        id: files.id,
        colour: "gold",
        level: OUTSIDE_MOST,
        out: { window: "w9", x: 100, y: 80, w: 640, h: 400 },
      },
    ]);
    const onDesk = { ...files, windows: ["w2"] };
    expect(outsideOf(s, [onDesk], "rich", true), "a window in front keeps it on the desk").toEqual(
      [],
    );
  });

  it("only while she is at the window, and never while her work display or this is off", () => {
    const s = emptyState("en");
    const shown = (["out", "on", "waiting", "cut"] as const).map(
      (phase) => outsideOf(s, [thread({ phase })], "rich", true).length,
    );
    expect(shown).toEqual([1, 1, 1, 1]);
    const gone = (["faded", "back", "pulled"] as const).map(
      (phase) => outsideOf(s, [thread({ phase })], "rich", true).length,
    );
    expect(gone).toEqual([0, 0, 0]);
    expect(outsideOf(s, [thread()], "off", true)).toEqual([]);
    expect(outsideOf(s, [thread()], "rich", false)).toEqual([]);
    expect(outsideOf(s, [thread({ os: undefined })], "rich", true), "no app, no window").toEqual(
      [],
    );
  });
});

describe("where in another app's window her answer lies (ADR 0792)", () => {
  const send = { x: 600, y: 20, width: 60, height: 24, kind: "write" as const };
  const subject = { x: 40, y: 80, width: 400, height: 22, kind: "read" as const };
  const safari = (regions: (typeof send | typeof subject)[], more: Partial<PlacedThread> = {}) =>
    thread({
      id: "1:app:os:safari",
      os: "Safari",
      name: "Safari",
      focus: { window: 21, regions },
      ...more,
    });

  it("goes to the window the answer names, with its regions and what was read there before", () => {
    const s = emptyState("en");
    const earlier = earlierReads();
    const first = outsideOf(s, [safari([subject])], "rich", true, earlier);
    expect(first).toEqual([
      {
        id: "1:app:os:safari",
        colour: "gold",
        level: OUTSIDE_MOST,
        app: "Safari",
        window: 21,
        regions: [subject],
      },
    ]);
    const then = outsideOf(s, [safari([send])], "rich", true, earlier);
    expect(then[0]).toMatchObject({ window: 21, regions: [send], earlier: [subject] });
    // A thread with no app of its own (the Computer app's row) goes to that window too.
    const computer = safari([send], { os: undefined, id: "1:app:endue.computer" });
    expect(outsideOf(s, [computer], "rich", true)[0]).toMatchObject({
      window: 21,
      regions: [send],
    });
  });

  it("marks nothing while the thread grows out, nor in a window the answer did not name", () => {
    const s = emptyState("en");
    expect(outsideOf(s, [safari([send], { phase: "out" })], "rich", true)[0]).toEqual({
      id: "1:app:os:safari",
      colour: "gold",
      level: OUTSIDE_MOST,
      app: "Safari",
      window: 21,
    });
    const desk = thread({ focus: { regions: [send] } });
    expect(outsideOf(s, [desk], "rich", true)[0]).not.toHaveProperty("regions");
    // On the desk, with a window there in front, it stays on the desk.
    const onDesk = safari([send], { os: undefined, windows: ["w2"] });
    expect(outsideOf(s, [onDesk], "rich", true)).toEqual([]);
  });
});

describe("telling the shell", () => {
  let store: Store;
  let sent: OutsideReport[];
  let hear: ((ends: OutsideEnd[]) => void) | undefined;
  const host: OutsideHost = {
    show: (report) => sent.push(report),
    placed: (listener) => {
      hear = listener;
      return () => {
        hear = undefined;
      };
    },
  };

  beforeEach(() => {
    store = new Store(emptyState("en"));
    sent = [];
    hear = undefined;
  });

  it("sends the threads that leave with where she is, once per change, and keeps where they were found", () => {
    const root = document.createElement("div");
    const end = mountOutside({ store }, host, root);
    expect(sent).toEqual([{ threads: [], eris: null, moves: true }]);
    store.set({ erisThreads: [thread()] });
    expect(sent).toHaveLength(2);
    expect(sent[1]?.threads.map((t) => t.app)).toEqual(["com.apple.mail"]);
    expect(sent[1]?.eris).toEqual(expect.objectContaining({ x: expect.any(Number) }));
    store.set({ erisThreads: [thread({ since: 5 })] });
    expect(sent, "nothing the shell draws changed").toHaveLength(2);

    const found = { id: thread().id, x: 900, y: 40, w: 600, h: 500 };
    hear?.([found, { id: "gone", x: 0, y: 0, w: 1, h: 1 }]);
    expect(store.get().erisOutside).toEqual([found]);

    end();
    expect(sent.at(-1)).toEqual({ threads: [], eris: null, moves: false });
    expect(store.get().erisOutside).toEqual([]);
    expect(hear).toBeUndefined();
  });

  it("follows the settings: off stops them leaving, on sends them again", () => {
    const settings = new Settings();
    settings.setDefaults(THREADS_SETTINGS);
    const runtime = { settings } as unknown as ShellCtx["runtime"];
    store.set({ erisThreads: [thread()] });
    const end = mountOutside({ store, runtime }, host);
    expect(sent.at(-1)?.threads).toHaveLength(1);
    expect(sent.at(-1)?.eris, "no page to find her on").toBeNull();
    settings.set(THREADS_OUTSIDE, false);
    expect(sent.at(-1)?.threads).toEqual([]);
    settings.set(THREADS_OUTSIDE, true);
    settings.set(THREADS_INTENSITY, "off");
    expect(sent.at(-1)?.threads).toEqual([]);
    end();
  });

  it("moves only while her work shows rich and nobody asked for less motion", () => {
    const settings = new Settings();
    settings.setDefaults(THREADS_SETTINGS);
    let reduced = false;
    let themed: (() => void) | undefined;
    const themes = {
      onChange: (listener: () => void) => {
        themed = listener;
        return () => {
          themed = undefined;
        };
      },
    };
    const runtime = { settings, themes } as unknown as ShellCtx["runtime"];
    store.set({ erisThreads: [thread({ level: 1 })] });
    const end = mountOutside({ store, runtime, reduced: () => reduced }, host);
    const last = () => ({ moves: sent.at(-1)?.moves, level: sent.at(-1)?.threads[0]?.level });
    expect(last()).toEqual({ moves: true, level: OUTSIDE_MOVING });
    reduced = true;
    themed?.();
    expect(last()).toEqual({ moves: false, level: OUTSIDE_MOST });
    reduced = false;
    themed?.();
    expect(last().moves).toBe(true);
    settings.set(THREADS_INTENSITY, "calm");
    expect(last()).toEqual({ moves: false, level: OUTSIDE_MOST });
    settings.set(THREADS_INTENSITY, "rich");
    settings.set(THREADS_OUTSIDE, false);
    expect(last()).toEqual({ moves: false, level: undefined });
    end();
    expect(themed).toBeUndefined();
  });

  it("without a shell to tell, nothing", () => {
    const end = mountOutside({ store }, undefined);
    store.set({ erisThreads: [thread()] });
    end();
    expect(store.get().erisOutside).toEqual([]);
  });
});
