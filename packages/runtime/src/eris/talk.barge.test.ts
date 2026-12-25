/**
 * Acceptance tests of #1270 (ADR 0610) and #1478 (ADR 0757): while her reply plays through the
 * desk's own output, an echo ear listens on this computer with her voice taken out; a cut-in, or
 * the person's own words, stop her at once, and what the person says (past a cut-in) is the line
 * she answers next. The desk's own voices play outside the core, so her ear stays closed while they
 * speak (ADR 0601).
 */
import { describe, expect, test, vi } from "vitest";
import type { Bands, CaptureFrame, CaptureOptions, ShellBridge } from "../bridge/types";
import { echoEar } from "./barge";
import { END_UNSURE_MS } from "./endpoint";
import type { ErisState } from "./states";
import { type Ear, MIN_THINK_MS, type Speech, Talk } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** The person's question: loud for 400 ms from 100 ms on, then `words`. */
function question(words: string): Ear {
  let opened = -1;
  return {
    live: true,
    words: true,
    bands: (at) => {
      if (opened < 0) opened = at;
      return at - opened >= 100 && at - opened < 500 ? LOUD : SILENT;
    },
    interim: () => words,
    close: async () => words,
  };
}

/** Her reply through the desk: it plays until the test ends or cuts it. */
function deskSpeech() {
  const cuts: ((heard: string) => void)[] = [];
  let end: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  const stop = vi.fn(() => end());
  const speech: Speech = { done, waitForEnd: true, stop, onCut: (cut) => cuts.push(cut) };
  const cut = (heard: string) => {
    for (const listener of cuts) listener(heard);
    end();
  };
  return { speech, stop, cut, end: () => end() };
}

/** The desk's microphone with echo, and her output: the core's words come when the test says. */
function echoMic(echo = true) {
  let options: CaptureOptions | undefined;
  let onFrame: ((frame: CaptureFrame) => void) | undefined;
  let words = "";
  const stop = vi.fn(async () => options?.onHeard?.(words, true));
  const audio: ShellBridge["audio"] = {
    levels: () => ({ user: SILENT, eris: SILENT }),
    capture: vi.fn(async (listener: (frame: CaptureFrame) => void, _e, o?: CaptureOptions) => {
      onFrame = listener;
      options = o;
      return { captureId: "echo-1", echo, stop };
    }),
    out: { play: async () => {}, hush: async () => {}, onPlayed: () => () => {} },
  };
  const heard = (text: string) => {
    words = text;
    options?.onHeard?.(text, false);
  };
  return { audio, stop, heard, options: () => options, framed: () => onFrame !== undefined };
}

/** A desk where she answers `reply` in `voice`, and her echo ear is `mic`'s. */
function desk(voice: () => Speech, mic: ReturnType<typeof echoMic>, working = false) {
  const asked: string[] = [];
  const lines: string[] = [];
  const states: ErisState[] = [];
  const hush = vi.fn();
  let opened = 0;
  let now = 0;
  const talk = new Talk({
    lang: () => "ko",
    openEar: async () => (opened++ === 0 ? question("오늘 일정 알려줘") : "none"),
    answer: async (text) => {
      asked.push(text);
      return { text: "오늘은 일정이 세 개 있어요. 첫째는 열 시 회의예요." };
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: (text) => {
      lines.push(text);
      return now;
    },
    voice: () => voice(),
    setState: (s) => states.push(s),
    hush,
    cutEar: () => echoEar(mic.audio, "ko"),
    working: () => working,
  });
  const run = async (until: number, step = 50) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, asked, lines, states, hush, opened: () => opened, now: () => now };
}

/** Ask, and run until her reply is playing. */
async function speaking(t: ReturnType<typeof desk>) {
  t.talk.toggle(0);
  await t.run(500 + END_UNSURE_MS + MIN_THINK_MS + 200);
  expect(t.talk.phase).toBe("speaking");
}

describe("cutting in over her", () => {
  test("opens an echo ear while she speaks through the desk", async () => {
    const said = deskSpeech();
    const mic = echoMic();
    const t = desk(() => said.speech, mic);
    await speaking(t);
    expect(mic.audio.capture).toHaveBeenCalledTimes(1);
    // On-device words in her language, her voice taken out, and no wake word.
    expect(mic.options()?.transcribe).toEqual({ lang: "ko" });
    expect(mic.options()?.echo).toBe(true);
    expect(mic.options()?.wakeWord).toBeUndefined();
    // Words while she speaks are not a turn: only a cut makes one.
    mic.heard("세 개");
    await t.run(t.now() + 300);
    expect(t.talk.phase).toBe("speaking");
    // Her line ends: the ear closes with it, and nothing it heard was asked.
    said.end();
    await t.run(t.now() + 12_000);
    expect(t.talk.phase).toBe("off");
    expect(mic.stop).toHaveBeenCalledTimes(1);
    expect(t.asked).toEqual(["오늘 일정 알려줘"]);
  });

  test("a cut stops her and the rest is her next line", async () => {
    const said = deskSpeech();
    const mic = echoMic();
    const t = desk(() => said.speech, mic);
    await speaking(t);
    const hushed = t.hush.mock.calls.length;
    said.cut("잠깐");
    // Her soul text stops at once, and she listens on the same microphone with no question.
    expect(t.hush.mock.calls.length).toBe(hushed + 1);
    expect(t.talk.phase).toBe("listening");
    expect(t.states.at(-1)).toBe("listening");
    expect(t.opened()).toBe(1);
    expect(mic.audio.capture).toHaveBeenCalledTimes(1);
    mic.heard("잠깐 그거 말고 내일 일정");
    await t.run(t.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    // The words after the cut-in are the line she answers.
    expect(t.asked).toEqual(["오늘 일정 알려줘", "그거 말고 내일 일정"]);
    expect(mic.stop).toHaveBeenCalledTimes(1);
  });

  test("a cut by the person's own words keeps all of them as her next line", async () => {
    const said = deskSpeech();
    const mic = echoMic();
    const t = desk(() => said.speech, mic);
    await speaking(t);
    // The core cut her on the person's words: nothing to leave out of the line.
    mic.heard("내일 일정 알려줘");
    said.cut("");
    expect(t.talk.phase).toBe("listening");
    await t.run(t.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    expect(t.asked).toEqual(["오늘 일정 알려줘", "내일 일정 알려줘"]);

    // Words the ear heard before the person began (what was left of her voice) are left out.
    const again = deskSpeech();
    const mic2 = echoMic();
    const t2 = desk(() => again.speech, mic2);
    await speaking(t2);
    mic2.heard("세 개");
    again.cut("세 개");
    mic2.heard("세 개 내일 일정 알려줘");
    await t2.run(t2.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    expect(t2.asked).toEqual(["오늘 일정 알려줘", "내일 일정 알려줘"]);
  });

  test("a cut-in alone ends her turn without a word", async () => {
    const said = deskSpeech();
    const mic = echoMic();
    const t = desk(() => said.speech, mic);
    await speaking(t);
    said.cut("멈춰");
    mic.heard("멈춰");
    await t.run(t.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    expect(t.talk.phase).toBe("off");
    expect(t.asked).toEqual(["오늘 일정 알려줘"]);
    expect(t.lines).toHaveLength(1);
    expect(t.states.at(-1)).toBe("idle");
  });

  test("a cut by her held voice leaves a cut-in at the line's start out (ADR 0886)", async () => {
    // The core cut her as the person's voice held, before any word: it names none to leave out.
    const said = deskSpeech();
    const mic = echoMic();
    const t = desk(() => said.speech, mic);
    await speaking(t);
    said.cut("");
    mic.heard("잠깐 그거 말고 내일 일정");
    await t.run(t.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    expect(t.asked).toEqual(["오늘 일정 알려줘", "그거 말고 내일 일정"]);

    const alone = deskSpeech();
    const mic2 = echoMic();
    const t2 = desk(() => alone.speech, mic2);
    await speaking(t2);
    alone.cut("");
    mic2.heard("멈춰");
    await t2.run(t2.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    expect(t2.asked).toEqual(["오늘 일정 알려줘"]);
    expect(t2.talk.phase).toBe("off");
  });

  test("그만 said alone while a task runs is her next line whole, to stop it all", async () => {
    const said = deskSpeech();
    const mic = echoMic();
    const t = desk(() => said.speech, mic, true);
    await speaking(t);
    said.cut("그만");
    mic.heard("그만");
    await t.run(t.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    expect(t.asked).toEqual(["오늘 일정 알려줘", "그만"]);
    // With nothing running, it only stops her voice, as before.
    const idle = deskSpeech();
    const mic2 = echoMic();
    const t2 = desk(() => idle.speech, mic2);
    await speaking(t2);
    idle.cut("그만");
    mic2.heard("그만");
    await t2.run(t2.now() + END_UNSURE_MS + MIN_THINK_MS + 300);
    expect(t2.asked).toEqual(["오늘 일정 알려줘"]);
  });

  test("the desk's own voice keeps her ear closed", async () => {
    const own = deskSpeech();
    const { onCut: _, ...outside } = own.speech;
    const mic = echoMic();
    const t = desk(() => outside, mic);
    await speaking(t);
    // The local or system voice plays outside the core: nothing could take it out.
    expect(mic.audio.capture).not.toHaveBeenCalled();
    own.end();
    await t.run(t.now() + 12_000);
    expect(t.talk.phase).toBe("off");

    // A desk that cannot take her voice out opens no ear either.
    const deaf = echoMic(false);
    const d = desk(() => deskSpeech().speech, deaf);
    await speaking(d);
    await d.run(d.now() + 200);
    expect(deaf.audio.capture).toHaveBeenCalledTimes(1);
    expect(deaf.stop).toHaveBeenCalledTimes(1);
  });
});
