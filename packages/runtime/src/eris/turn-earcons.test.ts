/**
 * ADR 0698: a spoken turn sounds heard when the person's line ends, a soft thinking pulse while
 * she thinks (none for an answer that comes at once), and answer as she begins to speak: when her
 * answer first shows, which is when her voice begins it, not when it is handed to her voice.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { type Earcon, NOTES, QUIET } from "./earcons";
import { type Ear, Talk, type TalkDeps, type TalkPhase } from "./talk";
import { THINK_PULSE_AFTER_MS, THINK_PULSE_EVERY_MS, turnEarcons } from "./turn-earcons";

function drive() {
  const played: Earcon[] = [];
  const sounds = turnEarcons((e) => played.push(e));
  const at = (phase: TalkPhase, now: number, words = "") => {
    sounds.words(words);
    sounds.update(phase, now);
  };
  return { played, at, shown: () => sounds.shown() };
}

describe("turn earcons", () => {
  test("heard, thinking pulses, then answer, in that order", () => {
    const { played, at, shown } = drive();
    at("asking", 0);
    at("listening", 10);
    at("listening", 20, "소리 줄여");
    at("thinking", 30);
    expect(played).toEqual(["heard"]);
    at("thinking", 30 + THINK_PULSE_AFTER_MS - 1);
    expect(played).toEqual(["heard"]);
    for (let t = 30; t <= 30 + THINK_PULSE_AFTER_MS + THINK_PULSE_EVERY_MS; t += 16)
      at("thinking", t);
    at("thinking", 30 + THINK_PULSE_AFTER_MS + THINK_PULSE_EVERY_MS);
    expect(played).toEqual(["heard", "thinking", "thinking"]);
    at("speaking", 4000);
    shown();
    at("speaking", 6000);
    shown();
    at("off", 7000);
    expect(played).toEqual(["heard", "thinking", "thinking", "answer"]);
  });

  test("a quick answer has no pulse, and silence is not heard", () => {
    const { played, at, shown } = drive();
    at("listening", 0);
    at("listening", 10, "");
    at("thinking", 20);
    at("thinking", 200);
    // Her whole line shows in the frame she starts to speak, before the phase is read.
    shown();
    at("speaking", 300);
    expect(played).toEqual(["answer"]);
  });

  test("answer waits for her answer to show while her voice is still made", () => {
    const { played, at, shown } = drive();
    at("listening", 0);
    at("thinking", 20);
    at("speaking", 300);
    for (let t = 300; t < 1500; t += 16) at("speaking", t);
    expect(played).toEqual([]);
    shown();
    expect(played).toEqual(["answer"]);
    shown();
    at("off", 3000);
    expect(played).toEqual(["answer"]);
  });

  test("an answer that never shows has no answer earcon, and the next turn starts clean", () => {
    const { played, at, shown } = drive();
    at("thinking", 0);
    at("speaking", 300);
    at("off", 400);
    shown();
    at("listening", 500);
    at("thinking", 600);
    expect(played).toEqual([]);
    at("speaking", 700);
    shown();
    expect(played).toEqual(["answer"]);
  });

  test("a line said with no thinking before it has no answer earcon", () => {
    const { played, at, shown } = drive();
    at("asking", 0);
    shown();
    at("speaking", 10);
    shown();
    at("off", 2000);
    expect(played).toEqual([]);
  });

  test("the new earcons are short and softer than QUIET", () => {
    for (const earcon of ["heard", "thinking", "answer"] as const) {
      const notes = NOTES[earcon];
      const end = Math.max(...notes.map((n) => n.at + n.ms));
      expect(end, earcon).toBeLessThan(250);
      for (const n of notes) expect(n.gain ?? QUIET, earcon).toBeLessThan(QUIET);
    }
    // Heard falls, answer rises, thinking is the lowest and softest.
    const hz = (e: Earcon) => NOTES[e].map((n) => n.hz);
    const [h1 = 0, h2 = 0] = hz("heard");
    const [a1 = 0, a2 = 0] = hz("answer");
    expect(h1).toBeGreaterThan(h2);
    expect(a2).toBeGreaterThan(a1);
    expect(Math.max(...hz("thinking"))).toBeLessThan(Math.min(h2, a1));
  });
});

const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("turn earcons on a real turn", () => {
  test("a spoken question with a late answer sounds heard, thinking, answer", async () => {
    let opened = -1;
    let now = 0;
    const said = () => opened >= 0 && now - opened >= 100;
    const ear: Ear = {
      live: true,
      words: true,
      bands: (at) => {
        now = at;
        if (opened < 0) opened = at;
        return at - opened >= 100 && at - opened < 500 ? LOUD : SILENT;
      },
      interim: () => (said() ? "오늘 일정 알려줘" : ""),
      close: async () => (said() ? "오늘 일정 알려줘" : ""),
    };
    let reply: (text: string) => void = () => {};
    const played: Earcon[] = [];
    const sounds = turnEarcons((e) => played.push(e));
    const deps: TalkDeps = {
      lang: () => "ko",
      openEar: async () => ear,
      answer: () => new Promise((r) => (reply = (text) => r({ text }))),
      hearing: (words) => sounds.words(words),
      typeInstead: () => {},
      failed: () => {},
      line: () => {
        sounds.shown();
        return 0;
      },
      // Her voice, still saying the answer.
      voice: () => ({ done: new Promise<void>(() => {}), waitForEnd: true, stop: () => {} }),
      setState: () => {},
      hush: () => {},
    };
    const talk = new Talk(deps);
    const frame = (t: number) => {
      talk.update(t);
      sounds.update(talk.phase, t);
    };
    talk.toggle(0);
    await flush();
    let t = 0;
    for (; talk.phase !== "thinking" && t < 5000; t += 16) frame(t);
    expect(played).toEqual(["heard"]);
    await flush();
    const thought = t;
    for (; t < thought + 2500; t += 16) frame(t);
    expect(played.filter((e) => e === "thinking").length).toBeGreaterThanOrEqual(2);
    reply("세 시에 회의가 있어요.");
    await flush();
    await flush();
    for (; talk.phase !== "speaking" && t < thought + 5000; t += 16) frame(t);
    frame(t);
    expect(played.at(-1)).toBe("answer");
    expect(played.filter((e) => e === "answer")).toHaveLength(1);
  });
});
