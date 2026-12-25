/**
 * Her line's end heard from how it was said (ADR 0880): once the person was quiet `QUIET_MS`, the
 * line-end model hears the line's last eight seconds, once per quiet stretch and `MOST` a line; a
 * line it is sure is complete ends after a short quiet, one it is sure is unfinished waits the
 * long pause, an answer between the bounds or about an earlier stretch changes nothing, and where
 * it and the decision model are sure and disagree, the word list decides.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { END_COMPLETE_MS, END_UNFINISHED_MS, END_UNSURE_MS } from "./endpoint";
import { type ForeseeHost, Foresight } from "./foresee";
import { LineWatch } from "./line-end";
import { type Ear, Talk } from "./talk";
import { BOUNDS, HEARD_END_MS, MOST, QUIET_MS, type TurnHost, TurnSight } from "./turn-sight";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
const TAIL = Int16Array.from([1, 2, 3]);

/** A model that answers `ended` for every line it hears, when told to. */
function model(ended: number | undefined) {
  const heard: Int16Array[] = [];
  let answer: (() => void)[] = [];
  const host: TurnHost = {
    ended: (samples) => {
      heard.push(samples);
      return new Promise((resolve) => answer.push(() => resolve(ended)));
    },
  };
  const answerAll = async () => {
    const now = answer;
    answer = [];
    for (const one of now) one();
    await flush();
  };
  return { host, heard, answerAll };
}

/** A recorded line: loud through `loud` ms, each word heard from its ms on, its tail kept. */
function recorded(loud: number, words: [string, number][], tail = true): Ear {
  let now = 0;
  const heard = () =>
    words
      .filter(([, at]) => at <= now)
      .map(([word]) => word)
      .join(" ");
  return {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      return at < loud ? LOUD : SILENT;
    },
    interim: heard,
    close: async () => heard(),
    ...(tail ? { tail: () => TAIL } : {}),
  };
}

function talking(ear: Ear, deps: { turns?: TurnSight; foresight?: Foresight } = {}) {
  let now = 0;
  const talk = new Talk({
    lang: () => "ko",
    ...deps,
    openEar: async () => ear,
    answer: async () => ({ text: "네." }),
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => now,
    voice: () => null,
    setState: () => {},
    hush: () => {},
  });
  const run = async (until: number, answer: () => Promise<unknown>) => {
    for (; now <= until; now += 10) {
      talk.update(now);
      await flush();
      await answer();
    }
  };
  return { talk, run };
}

// "오늘 서울 날씨" reads unsure to the word list: alone, it waits END_UNSURE_MS.
const WEATHER: [string, number][] = [
  ["오늘", 0],
  ["서울", 200],
  ["날씨", 400],
];

describe("her line's end heard by the line-end model", () => {
  test("a quiet stretch is heard once, after QUIET_MS, at most MOST a line", async () => {
    const m = model(0.5);
    const sight = new TurnSight(m.host);
    sight.start();
    const tail = () => TAIL;
    sight.heard(QUIET_MS - 10, 0, "ko", tail);
    expect(m.heard).toHaveLength(0);
    sight.heard(QUIET_MS, 0, "ko", tail);
    // One at a time, and never twice for one stretch.
    sight.heard(QUIET_MS + 50, 0, "ko", tail);
    await m.answerAll();
    sight.heard(QUIET_MS + 100, 0, "ko", tail);
    expect(m.heard).toEqual([TAIL]);
    let loud = 1_000;
    for (let i = 1; i < MOST + 2; i++, loud += 1_000) {
      sight.heard(loud + QUIET_MS, loud, "ko", tail);
      await m.answerAll();
    }
    expect(m.heard).toHaveLength(MOST);
    // A new line hears again; an ear that keeps no audio, or nothing yet, is not heard.
    sight.start();
    sight.heard(QUIET_MS, 0, "ko", undefined);
    sight.heard(QUIET_MS, 0, "ko", () => new Int16Array(0));
    expect(m.heard).toHaveLength(MOST);
    sight.heard(QUIET_MS + 10, 0, "ko", tail);
    expect(m.heard).toHaveLength(MOST + 1);
  });

  test("each language's bounds decide; an answer between them, stale or late changes nothing", async () => {
    for (const lang of ["ko", "ja", "zh", "en", "fr", "de"] as const) {
      const { ended, unfinished } = BOUNDS[lang];
      for (const [p, want] of [
        [ended, HEARD_END_MS],
        [1, HEARD_END_MS],
        [ended - 0.005, undefined],
        [unfinished + 0.005, undefined],
        [unfinished, END_UNFINISHED_MS],
        [0, END_UNFINISHED_MS],
        [Number.NaN, undefined],
      ] as const) {
        const m = model(p);
        const sight = new TurnSight(m.host);
        sight.start();
        sight.heard(500 + QUIET_MS, 500, lang, () => TAIL);
        expect(sight.pause(500, lang), `${lang} before the answer`).toBeUndefined();
        await m.answerAll();
        expect(sight.pause(500, lang), `${lang} ${p}`).toBe(want);
        // A sound after it: a new stretch the answer was not about.
        expect(sight.pause(900, lang)).toBeUndefined();
      }
    }
    // An answer that comes after the line ended belongs to no line.
    const m = model(1);
    const sight = new TurnSight(m.host);
    sight.start();
    sight.heard(QUIET_MS, 0, "ko", () => TAIL);
    sight.start();
    await m.answerAll();
    expect(sight.pause(0, "ko")).toBeUndefined();
    // A model that failed is no answer.
    const failing = new TurnSight({ ended: () => Promise.reject(new Error("gone")) });
    failing.start();
    failing.heard(QUIET_MS, 0, "ko", () => TAIL);
    await flush();
    expect(failing.pause(0, "ko")).toBeUndefined();
  });

  test("a line the model is sure is complete ends after a short quiet", async () => {
    const m = model(0.99);
    const sure = talking(recorded(600, WEATHER), { turns: new TurnSight(m.host) });
    sure.talk.toggle(0);
    await sure.run(600 + QUIET_MS + HEARD_END_MS, m.answerAll);
    expect(m.heard.length).toBeGreaterThan(0);
    expect(sure.talk.phase).toBe("thinking");
    // Without the model, or an ear that keeps no audio, the word list waits its pause.
    for (const plain of [
      talking(recorded(600, WEATHER)),
      talking(recorded(600, WEATHER, false), { turns: new TurnSight(model(0.99).host) }),
    ]) {
      plain.talk.toggle(0);
      await plain.run(600 + QUIET_MS + HEARD_END_MS, flush);
      expect(plain.talk.phase).toBe("listening");
      await plain.run(600 + END_UNSURE_MS + 40, flush);
      expect(plain.talk.phase).toBe("thinking");
    }
  });

  test("a line the model is sure is unfinished waits the long pause", async () => {
    // "메일 보내줘" reads complete to the word list; the model hears it unfinished.
    const words: [string, number][] = [
      ["메일", 0],
      ["보내줘", 300],
    ];
    const m = model(0.02);
    const more = talking(recorded(500, words), { turns: new TurnSight(m.host) });
    more.talk.toggle(0);
    await more.run(500 + END_COMPLETE_MS + 200, m.answerAll);
    expect(more.talk.phase).toBe("listening");
    await more.run(500 + END_UNFINISHED_MS + 40, m.answerAll);
    expect(more.talk.phase).toBe("thinking");
  });

  test("where the decision model and the line-end model are sure and disagree, the words decide", async () => {
    const reads: ForeseeHost = {
      begin: () => {},
      ask: async () => true,
      onForeseen: (listener) => {
        queueMicrotask(() => listener("오늘 서울 날씨", 0.02));
        return () => {};
      },
    };
    const m = model(0.99);
    const both = new LineWatch(new Foresight(reads), new TurnSight(m.host));
    both.start(0);
    await flush();
    let at = 0;
    for (; at <= 600 + QUIET_MS; at += 10)
      both.frame(at, at < 600 ? LOUD : SILENT, "오늘 서울 날씨", "ko", () => TAIL);
    await m.answerAll();
    // Sure either way, they disagree: the word list's unsure pause, not the short one or the long.
    let state = both.frame(at, SILENT, "오늘 서울 날씨", "ko", () => TAIL);
    expect(state.ended).toBe(false);
    for (; at < 590 + END_UNSURE_MS; at += 10)
      state = both.frame(at, SILENT, "오늘 서울 날씨", "ko", () => TAIL);
    expect(state.ended).toBe(false);
    state = both.frame(600 + END_UNSURE_MS + 20, SILENT, "오늘 서울 날씨", "ko", () => TAIL);
    expect(state.ended).toBe(true);
  });
});
