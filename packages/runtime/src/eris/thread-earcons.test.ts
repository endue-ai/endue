// The sounds of her threads (ADR 0791): which change makes which sound, the gap between two, the
// quiet while anyone speaks, and how the strength, the earcons switch and reduced motion bear on them.
import { describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { Ticker } from "../shell/ticker";
import { EARCONS_SETTING, earcons, NOTES, QUIET } from "./earcons";
import {
  GAP_MS,
  mountThreadEarcons,
  speaking,
  type ThreadEarcon,
  threadEarcons,
} from "./thread-earcons";
import type { PlacedThread } from "./threads";
import { THREADS_INTENSITY, THREADS_SETTINGS } from "./threads-settings";

const thread = (id: string, more: Partial<PlacedThread> = {}): PlacedThread => ({
  id,
  task: 1,
  place: id,
  kind: "app",
  name: "Mail",
  colour: "gold",
  phase: "out",
  since: 0,
  level: 1,
  calls: 1,
  lead: true,
  windows: [],
  ...more,
});

const rich = { intensity: "rich" as const, quiet: false };

describe("which change of a thread sounds", () => {
  it("a tick when it reaches its place, two notes when a line comes back, a low tone when cut", () => {
    const played: ThreadEarcon[] = [];
    const sounds = threadEarcons((s) => played.push(s));
    sounds.update([thread("a")], 0, rich);
    expect(played, "growing out is silent").toEqual([]);
    sounds.update([thread("a", { phase: "on" })], 1000, rich);
    sounds.update([thread("a", { phase: "on" })], 2000, rich);
    sounds.update([thread("a", { phase: "faded", gist: "3 events" })], 3000, rich);
    sounds.update([thread("a", { phase: "faded", gist: "3 events" })], 4000, rich);
    sounds.update([thread("a", { phase: "cut", gist: "3 events" })], 5000, rich);
    sounds.update([], 6000, rich);
    expect(played).toEqual(["reached", "value", "cut"]);
  });

  it("one at a time: at most one each GAP_MS, the most telling of those due at once", () => {
    const played: Array<[ThreadEarcon, number]> = [];
    const sounds = threadEarcons((s) => played.push([s, now]));
    let now = 0;
    sounds.update([thread("a"), thread("b"), thread("c")], now, rich);
    now = 700;
    sounds.update(
      [
        thread("a", { phase: "on" }),
        thread("b", { phase: "on", gist: "2 notes" }),
        thread("c", { phase: "cut" }),
      ],
      now,
      rich,
    );
    now += GAP_MS - 1;
    sounds.update([thread("d", { phase: "on" })], now, rich);
    now += 1;
    sounds.update([thread("d", { phase: "on", gist: "1 tab" })], now, rich);
    expect(played).toEqual([
      ["cut", 700],
      ["value", 700 + GAP_MS],
    ]);
  });

  it("none while anyone speaks, none when off, only the cut when calm", () => {
    const played: ThreadEarcon[] = [];
    const sounds = threadEarcons((s) => played.push(s));
    sounds.update([thread("a")], 0, rich);
    sounds.update([thread("a", { phase: "on" })], 1000, { intensity: "rich", quiet: true });
    sounds.update([thread("a", { phase: "on", gist: "x" })], 2000, {
      intensity: "off",
      quiet: false,
    });
    sounds.update([thread("a", { phase: "on", gist: "y" })], 3000, {
      intensity: "calm",
      quiet: false,
    });
    expect(played, "the change that was missed is not played later").toEqual([]);
    sounds.update([thread("a", { phase: "cut", gist: "y" })], 4000, {
      intensity: "calm",
      quiet: false,
    });
    expect(played).toEqual(["cut"]);
  });

  it("she or the person speaks: a spoken turn's voice, her voice heard, or the desk hears theirs", () => {
    const silent = { user: [0, 0], eris: [0, 0] };
    expect(speaking("off", silent)).toBe(false);
    expect(speaking("thinking", silent)).toBe(false);
    expect(speaking("listening")).toBe(true);
    expect(speaking("speaking")).toBe(true);
    expect(speaking("asking")).toBe(true);
    expect(speaking("off", { user: [0], eris: [0.3] }), "a line of hers said aloud").toBe(true);
    const voice = {
      active: ["speaking" as const],
      unknown: [],
      voice: false,
      hud: true,
      listen: true,
      since: "",
    };
    expect(speaking("off", silent, voice)).toBe(true);
  });

  it("are softer than any other earcon of hers", () => {
    const softest = Math.min(
      ...(
        ["wake", "done", "problem", "asking", "due", "heard", "thinking", "answer"] as const
      ).flatMap((e) => NOTES[e].map((n) => n.gain ?? QUIET)),
    );
    for (const e of ["reached", "value", "cut"] as const) {
      for (const n of NOTES[e]) expect(n.gain ?? QUIET, e).toBeLessThan(softest);
    }
  });
});

describe("on the desk", () => {
  it("plays as the store's threads change, follows the strength, and stops with the earcons switch", () => {
    const clock = new ManualClock();
    const store = new Store(emptyState("en"));
    const settings = new Settings();
    settings.setDefaults({
      ...THREADS_SETTINGS,
      [EARCONS_SETTING]: { kind: "boolean", default: true },
    });
    const runtime = { settings } as unknown as ShellCtx["runtime"];
    // Reduced motion leaves the sounds alone: the context has no say in them.
    const ctx = { store, ticker: new Ticker(clock), runtime, reduced: () => true };
    const tones: number[] = [];
    const audio = {
      state: "running",
      currentTime: 0,
      destination: {},
      createOscillator: () => ({
        type: "",
        frequency: { value: 0 },
        connect: (g: unknown) => g,
        start: () => undefined,
        stop: () => undefined,
      }),
      createGain: () => ({
        gain: {
          setValueAtTime: () => undefined,
          linearRampToValueAtTime: (v: number) => tones.push(v),
          exponentialRampToValueAtTime: () => undefined,
        },
        connect: () => undefined,
      }),
      close: async () => undefined,
    } as unknown as AudioContext;
    const sounds = earcons({
      on: () => settings.get<unknown>(EARCONS_SETTING) !== false,
      context: () => audio,
    });
    const played: string[] = [];
    const end = mountThreadEarcons(
      ctx,
      (e) => {
        played.push(e);
        sounds.play(e);
      },
      () => "off",
    );
    store.set({ erisThreads: [thread("a")] });
    clock.advance(1000);
    store.set({ erisThreads: [thread("a", { phase: "on" })] });
    expect(played).toEqual(["reached"]);
    expect(tones).toEqual([0.03]);
    settings.set(THREADS_INTENSITY, "calm");
    clock.advance(1000);
    store.set({ erisThreads: [thread("a", { phase: "on", gist: "3 events" })] });
    expect(played, "calm: only a cut sounds").toEqual(["reached"]);
    settings.set(EARCONS_SETTING, false);
    clock.advance(1000);
    store.set({ erisThreads: [thread("a", { phase: "cut", gist: "3 events" })] });
    expect(played).toEqual(["reached", "cut"]);
    expect(tones, "the earcons switch silences it").toEqual([0.03]);
    end();
  });
});
