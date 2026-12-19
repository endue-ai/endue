/**
 * Acceptance tests of ADR 0832: Eris rests over other apps as a small island. Where
 * `desk.eris.island` is on her HUD no longer hides at rest: it says she rests, that she is at
 * work, or how many of her questions wait, whatever Listening says; her turn shows over it and the
 * rest comes back when the turn's line has stayed its time; closed, it goes back to rest; off, the
 * HUD hides at rest as before (ADR 0604). A press that opens the desk is not heard as a choice.
 */
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import { Hud, type HudAct, type HudDeps, type HudHost, type HudView, LINGER_MS } from "./hud";
import { atWork, type IslandDeps, restView } from "./island";

function setup(over: Partial<HudDeps> = {}) {
  const clock = new ManualClock();
  const sent: Array<HudView | null> = [];
  const acts = new Set<(act: HudAct) => void>();
  const host: HudHost = {
    show: (view) => sent.push(view),
    reset: () => {},
    acts: (listener) => {
      acts.add(listener);
      return () => acts.delete(listener);
    },
  };
  const now = { on: true, listening: false, waiting: 0, working: false };
  const heard: number[] = [];
  const island: IslandDeps = {
    on: () => now.on,
    waiting: () => now.waiting,
    working: () => now.working,
  };
  const hud = new Hud({
    host,
    on: () => now.listening,
    lang: () => "ko",
    clock,
    hear: async (n) => {
      heard.push(n);
      return undefined;
    },
    island,
    ...over,
  });
  return {
    clock,
    hud,
    sent,
    now,
    heard,
    last: () => sent.at(-1),
    press: (act: HudAct) => {
      for (const listener of acts) listener(act);
    },
  };
}

const REST = { ring: "rest", heard: "", line: "", follow: 0, choices: [], lang: "ko", rest: true };

describe("what the island says at rest", () => {
  test("she rests, with Listening off too", () => {
    const { hud, sent } = setup();
    hud.refresh();
    expect(sent).toEqual([REST]);
  });

  test("she is at work while a task of hers runs", () => {
    const { hud, now, last } = setup();
    hud.refresh();
    now.working = true;
    hud.refresh();
    expect(last()).toEqual({ ...REST, ring: "working" });
    now.working = false;
    hud.refresh();
    expect(last()).toEqual(REST);
  });

  test("her questions that wait come before her work, with how many", () => {
    const { hud, now, last } = setup();
    now.working = true;
    now.waiting = 2;
    hud.refresh();
    expect(last()).toEqual({ ...REST, ring: "asking", waiting: 2 });
    now.waiting = 0;
    hud.refresh();
    expect(last()).toEqual({ ...REST, ring: "working" });
  });

  test("nothing is sent twice", () => {
    const { hud, sent } = setup();
    hud.refresh();
    hud.refresh();
    hud.tick("off", null);
    expect(sent).toHaveLength(1);
  });

  test("off, the HUD hides at rest as before", () => {
    const { hud, now, sent, last } = setup();
    now.on = false;
    hud.refresh();
    expect(sent).toEqual([]);
    now.on = true;
    hud.refresh();
    expect(last()).toEqual(REST);
    now.on = false;
    hud.refresh();
    expect(last()).toBeNull();
  });

  test("a desk without the island keeps the HUD of ADR 0604", () => {
    expect(restView(undefined, "en")).toBeNull();
    const { hud, sent } = setup({ island: undefined });
    hud.refresh();
    hud.tick("off", null);
    expect(sent).toEqual([]);
  });
});

describe("whether she is at work", () => {
  const task = (state: string) => ({ state }) as never;
  const helper = (state: string) => ({ state }) as never;

  test("a task of hers that runs, or work she handed on that still goes", () => {
    expect(atWork({ erisTasks: [], helpers: [] })).toBe(false);
    expect(atWork({ erisTasks: [task("done"), task("waiting")], helpers: [] })).toBe(false);
    expect(atWork({ erisTasks: [task("done"), task("running")], helpers: [] })).toBe(true);
    expect(atWork({ erisTasks: [], helpers: [helper("done"), helper("failed")] })).toBe(false);
    expect(atWork({ erisTasks: [], helpers: [helper("queued")] })).toBe(true);
    expect(atWork({ erisTasks: [], helpers: [helper("running")] })).toBe(true);
  });
});

describe("her turn over the island", () => {
  test("a turn shows over the rest, which comes back once its line has stayed", () => {
    const { hud, now, clock, last } = setup();
    now.listening = true;
    hud.refresh();
    expect(last()).toEqual(REST);
    hud.woke();
    hud.tick("listening", null);
    expect(last()).toMatchObject({ ring: "listening" });
    expect(last()?.rest).toBeUndefined();
    hud.tick("thinking", null);
    hud.said("메모를 열었어요.");
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "done", line: "메모를 열었어요." });
    clock.advance(LINGER_MS + 2);
    expect(last()).toEqual(REST);
  });

  test("closed, it goes back to rest instead of hiding", () => {
    const { hud, now, last, press } = setup();
    now.listening = true;
    hud.woke();
    hud.tick("listening", null);
    press({ act: "close" });
    expect(last()).toEqual(REST);
    // Her ear opening again shows her turn, as before.
    hud.woke();
    expect(last()).toMatchObject({ ring: "listening" });
  });

  test("a press that opens the desk is not heard as a choice", async () => {
    const { hud, heard, sent, press } = setup();
    hud.refresh();
    press({ act: "open" });
    press({ act: "open", from: { x: 640, y: 20 } });
    await Promise.resolve();
    expect(heard).toEqual([]);
    expect(sent).toEqual([REST]);
  });
});
