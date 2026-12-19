/**
 * Acceptance tests of ADR 0832: Eris rests over other apps as a small island. Where
 * `desk.eris.island` is on her HUD no longer hides at rest: one sentence says she rests, who works
 * and how much of that work has ended, or whose question waits, whatever Listening says; her turn
 * shows over it and the rest comes back when the turn's line has stayed its time; closed, it goes
 * back to rest; off, the HUD hides at rest as before (ADR 0604). A press that opens the desk is
 * not heard as a choice. The desk's own page reads the same standing and sentence.
 */
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import { Hud, type HudAct, type HudDeps, type HudHost, type HudView, LINGER_MS } from "./hud";
import { atWork, type IslandDeps, islandNow, restView, standingLine, standingOf } from "./island";

type Work = Parameters<typeof standingOf>[0];
const task = (state: string) => ({ state }) as Work["erisTasks"][number];
const helper = (name: string, state: string, batch = "b1") =>
  ({ name, state, batch }) as Work["helpers"][number];
const IDLE: Work = { erisTasks: [], helpers: [] };
const HERS: Work = { erisTasks: [task("running")], helpers: [] };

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
  const now = { on: true, listening: false, work: IDLE, asks: [] as Array<{ from?: string }> };
  const heard: number[] = [];
  const island: IslandDeps = {
    on: () => now.on,
    now: () => islandNow("ko", now.work, now.asks),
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

const REST = {
  ring: "rest",
  heard: "",
  line: "Eris가 쉬고 있어요",
  follow: 0,
  choices: [],
  lang: "ko",
  rest: true,
};
const AT_WORK = { ...REST, ring: "working", line: "Eris가 일하고 있어요" };

describe("what the island says at rest", () => {
  test("she rests, with Listening off too", () => {
    const { hud, sent } = setup();
    hud.refresh();
    expect(sent).toEqual([REST]);
  });

  test("she is at work while a task of hers runs", () => {
    const { hud, now, last } = setup();
    hud.refresh();
    now.work = HERS;
    hud.refresh();
    expect(last()).toEqual(AT_WORK);
    now.work = IDLE;
    hud.refresh();
    expect(last()).toEqual(REST);
  });

  test("the agents her work went to are named, with how much of it has ended", () => {
    const { hud, now, last } = setup();
    // The store lists the newest first.
    now.work = {
      erisTasks: [],
      helpers: [
        helper("Claude Code", "running"),
        helper("Codex", "queued"),
        helper("Codex", "done"),
        helper("Gemini", "done", "b0"),
      ],
    };
    hud.refresh();
    expect(last()).toEqual({
      ...REST,
      ring: "working",
      line: "Codex 및 Claude Code 일하는 중",
      detail: "3개 중 1개 끝남",
    });
  });

  test("her questions that wait come before her work, with how many", () => {
    const { hud, now, last } = setup();
    now.work = HERS;
    now.asks = [{}, { from: "Codex" }];
    hud.refresh();
    expect(last()).toEqual({
      ...REST,
      ring: "asking",
      line: "답을 기다리는 질문 2개",
      waiting: 2,
    });
    now.asks = [];
    hud.refresh();
    expect(last()).toEqual(AT_WORK);
  });

  test("one question of an agent's says whose it is", () => {
    const { hud, now, last } = setup();
    now.asks = [{ from: "Claude Code" }];
    hud.refresh();
    expect(last()).toEqual({
      ...REST,
      ring: "asking",
      line: "Claude Code의 질문이 있어요",
      waiting: 1,
    });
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

describe("how she stands, for the island and the desk's own page", () => {
  test("a task of hers that runs, or work she handed on that still goes", () => {
    expect(atWork(IDLE)).toBe(false);
    expect(atWork({ erisTasks: [task("done"), task("waiting")], helpers: [] })).toBe(false);
    expect(atWork({ erisTasks: [task("done"), task("running")], helpers: [] })).toBe(true);
    expect(atWork({ erisTasks: [], helpers: [helper("A", "done"), helper("B", "failed")] })).toBe(
      false,
    );
    expect(atWork({ erisTasks: [], helpers: [helper("A", "queued")] })).toBe(true);
    expect(atWork({ erisTasks: [], helpers: [helper("A", "running")] })).toBe(true);
  });

  test("who works, each once, and the pieces of the batches that still go", () => {
    const helpers = [
      helper("Codex", "running", "b2"),
      helper("Claude Code", "needs_input", "b2"),
      helper("Codex", "failed", "b2"),
      helper("Codex", "running", "b1"),
      helper("Gemini", "done", "b0"),
    ];
    expect(standingOf({ erisTasks: [], helpers })).toEqual({
      ring: "working",
      who: ["Codex"],
      total: 4,
      done: 1,
      waiting: 0,
    });
    expect(standingOf(IDLE, [{ from: "Codex" }, {}])).toEqual({
      ring: "asking",
      who: [],
      total: 0,
      done: 0,
      waiting: 2,
      asker: "Codex",
    });
  });

  test("the sentence, in the desk's language", () => {
    const working = { ring: "working" as const, total: 0, done: 0, waiting: 0 };
    expect(standingLine("en", { ...working, who: [] })).toEqual({ line: "Eris is at work" });
    expect(standingLine("en", { ...working, who: ["Codex"], total: 1 })).toEqual({
      line: "Codex is at work",
    });
    expect(
      standingLine("en", { ...working, who: ["Codex", "Claude Code"], total: 3, done: 1 }),
    ).toEqual({ line: "Codex and Claude Code are at work", detail: "1 of 3 done" });
    expect(standingLine("en", { ...working, who: ["A", "B", "C"], total: 3 })).toEqual({
      line: "3 agents are at work",
      detail: "0 of 3 done",
    });
    const asking = { ring: "asking" as const, who: [], total: 0, done: 0 };
    expect(standingLine("en", { ...asking, waiting: 1 })).toEqual({
      line: "1 question waits for you",
    });
    expect(standingLine("en", { ...asking, waiting: 1, asker: "Codex" })).toEqual({
      line: "Codex has a question",
    });
    expect(standingLine("en", { ...asking, waiting: 3, asker: "Codex" })).toEqual({
      line: "3 questions wait for you",
    });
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
