/**
 * Her line read while the person says it (ADR 0800): the words so far are asked about once they
 * stood still, one ask at a time, at most four a line and never twice for the same words; a line the
 * model is sure is finished ends after a short quiet, one it is sure is not waits the long pause.
 * As a line begins the desk is told, so that what it will be asked on opens meanwhile (ADR 0982).
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { END_COMPLETE_MS, END_UNFINISHED_MS, END_UNSURE_MS } from "./endpoint";
import { FORESEEN_END_MS, type ForeseeHost, Foresight, MOST, OPEN_MS, STILL_MS } from "./foresee";
import { LineWatch } from "./line-end";
import { type Ear, NO_SPEECH_MS, Talk, type TalkDeps } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** A desk that reads lines: `finished` says how likely each is finished; `asked` false says none. */
function host(finished: (text: string) => number | undefined, asked = true) {
  const asks: string[] = [];
  const listeners = new Set<(text: string, finished: number | undefined) => void>();
  let answer: (() => void)[] = [];
  let begun = 0;
  const desk: ForeseeHost = {
    begin: () => {
      begun += 1;
    },
    ask: (text) => {
      asks.push(text);
      return new Promise((resolve) => {
        answer.push(() => {
          resolve(asked);
          if (asked) for (const listener of listeners) listener(text, finished(text));
        });
      });
    },
    onForeseen: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const answerAll = async () => {
    const now = answer;
    answer = [];
    for (const one of now) one();
    await flush();
  };
  return { desk, asks, answerAll, begun: () => begun, listening: () => listeners.size };
}

/** A recorded line: loud through `loud` ms, each word heard from its ms on. */
function recorded(loud: number, words: [string, number][]) {
  let now = 0;
  const heard = () =>
    words
      .filter(([, at]) => at <= now)
      .map(([word]) => word)
      .join(" ");
  const ear: Ear = {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      return at < loud ? LOUD : SILENT;
    },
    interim: heard,
    close: async () => heard(),
  };
  return ear;
}

function talking(ear: Ear, foresight?: Foresight, more: Partial<TalkDeps> = {}) {
  let now = 0;
  const talk = new Talk({
    lang: () => "ko",
    ...(foresight ? { foresight } : {}),
    openEar: async () => ear,
    answer: async () => ({ text: "네." }),
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => now,
    voice: () => null,
    setState: () => {},
    hush: () => {},
    ...more,
  });
  const run = async (until: number, step = 10) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run };
}

describe("her line read while it is said", () => {
  test("words are asked about once they stood still, never twice, at most four a line", async () => {
    const d = host(() => 0.5);
    const sight = new Foresight(d.desk);
    sight.start(0);
    sight.heard("메일", 0);
    sight.heard("메일", STILL_MS - 10);
    expect(d.asks).toEqual([]);
    sight.heard("메일", STILL_MS);
    // One at a time: the next words wait for the answer.
    sight.heard("메일 보내", STILL_MS + 10);
    sight.heard("메일 보내", 2 * STILL_MS + 20);
    expect(d.asks).toEqual(["메일"]);
    await d.answerAll();
    sight.heard("메일 보내", 2 * STILL_MS + 30);
    await d.answerAll();
    // The same words, punctuation and spaces aside, are not asked again.
    sight.heard("메일 보내.", 3 * STILL_MS + 40);
    sight.heard("메일 보내.", 5 * STILL_MS);
    expect(d.asks).toEqual(["메일", "메일 보내"]);
    let at = 6 * STILL_MS;
    for (const words of ["a", "b", "c", "d"]) {
      sight.heard(words, at);
      sight.heard(words, at + STILL_MS);
      await d.answerAll();
      at += 2 * STILL_MS;
    }
    expect(d.asks).toHaveLength(MOST);
    // A new line asks again.
    sight.start(at);
    sight.heard("e", at);
    sight.heard("e", at + STILL_MS);
    expect(d.asks).toHaveLength(MOST + 1);
    sight.dispose();
    expect(d.listening()).toBe(0);
  });

  test("a desk that asks no model, or a line nobody asked her to hear, asks nothing more", async () => {
    const d = host(() => 0.95, false);
    const sight = new Foresight(d.desk);
    sight.start(0);
    sight.heard("음소거", 0);
    sight.heard("음소거", STILL_MS);
    await d.answerAll();
    sight.heard("음소거 해 줘", STILL_MS + 10);
    sight.heard("음소거 해 줘", 3 * STILL_MS);
    expect(d.asks).toEqual(["음소거"]);
    const hands = new LineWatch(sight);
    hands.start(0, false, "", false);
    hands.frame(0, LOUD, "불 꺼", "ko");
    hands.frame(STILL_MS + 10, LOUD, "불 꺼", "ko");
    expect(d.asks).toEqual(["음소거"]);
  });

  test("a line the model is sure is finished ends after a short quiet", async () => {
    // "오늘 서울 날씨" reads unsure to the word list: it would wait END_UNSURE_MS.
    const words: [string, number][] = [
      ["오늘", 0],
      ["서울", 200],
      ["날씨", 400],
    ];
    const d = host((text) => (text.endsWith("날씨") ? 0.95 : 0.3));
    const sure = talking(recorded(600, words), new Foresight(d.desk));
    sure.talk.toggle(0);
    for (let at = 0; at <= 600 + FORESEEN_END_MS + 60; at += 50) {
      await sure.run(at);
      await d.answerAll();
    }
    expect(d.asks.at(-1)).toBe("오늘 서울 날씨");
    expect(sure.talk.phase).toBe("thinking");
    const plain = talking(recorded(600, words));
    plain.talk.toggle(0);
    await plain.run(600 + FORESEEN_END_MS + 60);
    expect(plain.talk.phase).toBe("listening");
    await plain.run(600 + END_UNSURE_MS + 40);
    expect(plain.talk.phase).toBe("thinking");
  });

  test("a line the model is sure goes on waits the long pause", async () => {
    // "메일 보내줘" reads complete to the word list; the model holds it unfinished.
    const words: [string, number][] = [
      ["메일", 0],
      ["보내줘", 300],
    ];
    const d = host(() => 0.04);
    const more = talking(recorded(500, words), new Foresight(d.desk));
    more.talk.toggle(0);
    for (let at = 0; at <= 500 + END_COMPLETE_MS + 200; at += 50) {
      await more.run(at);
      await d.answerAll();
    }
    expect(more.talk.phase).toBe("listening");
    await more.run(500 + END_UNFINISHED_MS + 40);
    expect(more.talk.phase).toBe("thinking");
  });
});

describe("a line that begins", () => {
  const WORDS: [string, number][] = [
    ["메일", 0],
    ["보내줘", 300],
  ];

  test("the person starts one: the desk is told once, before her ear is even open", async () => {
    const d = host(() => 0.5);
    let open: (ear: Ear) => void = () => {};
    const openEar = () => new Promise<Ear>((resolve) => (open = resolve));
    const one = talking(recorded(500, WORDS), new Foresight(d.desk), { openEar });
    expect(d.begun()).toBe(0);
    one.talk.toggle(0);
    expect(one.talk.phase).toBe("asking");
    expect(d.begun()).toBe(1);
    // A second press while the microphone is asked for starts nothing more.
    one.talk.toggle(0);
    open(recorded(500, WORDS));
    await one.run(500 + END_COMPLETE_MS + 200);
    expect(one.talk.phase).not.toBe("listening");
    expect(d.begun()).toBe(1);
    // The next one is told of at once, however soon it comes.
    one.talk.cancel();
    one.talk.toggle(500 + END_COMPLETE_MS + 300);
    expect(d.begun()).toBe(2);
  });

  test("a microphone that is refused, or no decision model, is told no differently", async () => {
    const d = host(() => 0.5, false);
    const refused = talking(recorded(0, []), new Foresight(d.desk), {
      openEar: async () => "refused",
    });
    refused.talk.toggle(0);
    await refused.run(50);
    expect(d.begun()).toBe(1);
    // Where the desk reads no line while it is said, there is nobody to tell.
    const plain = talking(recorded(500, WORDS));
    plain.talk.toggle(0);
    await plain.run(100);
    expect(plain.talk.phase).toBe("listening");
  });

  test("kept listening: silence tells the desk nothing, however long, and first words do", async () => {
    const d = host(() => 0.5);
    let now = 0;
    let words = "";
    const ear: Ear = {
      live: true,
      words: true,
      bands: (at) => {
        now = at;
        return SILENT;
      },
      interim: () => words,
      close: async () => words,
    };
    const kept = { on: () => true, end: () => {}, ends: () => false };
    const { talk, run } = talking(ear, new Foresight(d.desk), { kept });
    talk.toggle(0);
    expect(d.begun()).toBe(1);
    await run(3 * OPEN_MS, 500);
    expect(now).toBeGreaterThan(20 * NO_SPEECH_MS);
    expect(talk.phase).toBe("listening");
    expect(d.begun()).toBe(1);
    words = "메일";
    await run(3 * OPEN_MS + 1000, 500);
    expect(d.begun()).toBe(2);
    // The rest of the line, and one that follows it within the minute, find it open.
    words = "메일 보내줘";
    await run(3 * OPEN_MS + 2000, 500);
    expect(d.begun()).toBe(2);
  });

  test("a line long in the saying is told of again, before what it opened may be gone", () => {
    const d = host(() => 0.5);
    const sight = new Foresight(d.desk);
    sight.begin(0);
    sight.start(200);
    for (let at = 400; at <= OPEN_MS; at += 200) sight.heard(`말 ${at}`, at);
    expect(d.begun()).toBe(1);
    sight.heard("말 끝", OPEN_MS + 1);
    sight.heard("말 끝", OPEN_MS + 200);
    expect(d.begun()).toBe(2);
  });

  test("a line of hands-free use that nobody asked her to hear says nothing of itself", () => {
    const d = host(() => 0.5);
    const sight = new Foresight(d.desk);
    sight.start(0, false);
    for (const at of [0, 200, 2 * OPEN_MS]) sight.heard("텔레비전 소리", at);
    expect(d.begun()).toBe(0);
    // Words that are no words (a breath, punctuation) begin no line either.
    sight.start(0);
    for (const nothing of ["", " ", "…", "?!"]) sight.heard(nothing, 100);
    expect(d.begun()).toBe(0);
    sight.heard("응", 200);
    expect(d.begun()).toBe(1);
  });
});
