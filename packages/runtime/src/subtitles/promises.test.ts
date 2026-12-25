/**
 * What a call commits the person to (ADR 0951): read by the desk's own rules from the brain's
 * answer, once each, from the person's own lines alone, and never from the others' voice that the
 * microphone hears again from the speakers.
 */
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { type EarDeps, PromiseEar } from "./promise-ear";
import {
  type CallPromise,
  isNoted,
  isTheirs,
  MAX_PROMISES,
  mayPromise,
  promiseOf,
  promiseRules,
} from "./promises";
import { promptOf, Translator } from "./translate";

const NOTED: CallPromise[] = [
  { kind: "sheet", what: "40석 견적서" },
  { kind: "meeting", what: "2차 회의", start: "2026-12-29T10:00" },
];

describe("a promise", () => {
  it("is read whole, each part on one line and no longer than its row", () => {
    expect(
      promiseOf({ kind: "sheet", what: "40석\n견적서", by: " 오늘까지 ", to: "Sarah", place: 3 }),
    ).toEqual({ kind: "sheet", what: "40석 견적서", by: "오늘까지", to: "Sarah" });
    expect([...(promiseOf({ kind: "task", what: "가".repeat(300) })?.what ?? "")]).toHaveLength(60);
  });

  it.each([
    undefined,
    null,
    "sheet",
    {},
    { kind: "sheet" },
    { kind: "payment", what: "x" },
    { kind: "task", what: " " },
  ])("is none in %j", (value) => expect(promiseOf(value)).toBeUndefined());

  it("is a meeting only with a day and an hour; without them, something to do", () => {
    const at = (start: unknown) => promiseOf({ kind: "meeting", what: "회의", start });
    expect(at("2026-12-29T10:00")).toEqual({
      kind: "meeting",
      what: "회의",
      start: "2026-12-29T10:00",
    });
    for (const odd of [undefined, "Tuesday", "2026-12-29", "2026-13-40T10:00", "2026-12-29T10:00Z"])
      expect(at(odd)).toEqual({ kind: "task", what: "회의" });
  });

  it("is given once: said again, in other words, or for the same time", () => {
    expect(isNoted({ kind: "sheet", what: "견적서 (40석)" }, NOTED)).toBe(true);
    expect(isNoted({ kind: "sheet", what: "40석 견적서 초안" }, NOTED)).toBe(true);
    expect(isNoted({ kind: "document", what: "40석 견적서" }, NOTED)).toBe(false);
    expect(isNoted({ kind: "meeting", what: "다음 회의", start: "2026-12-29T10:00" }, NOTED)).toBe(
      true,
    );
    expect(isNoted({ kind: "meeting", what: "2차 회의", start: "2026-12-30T10:00" }, NOTED)).toBe(
      false,
    );
  });
});

describe("a line that may hold one", () => {
  it.each<[Language, string, boolean]>([
    ["ko", "네, 오늘 보낼게요.", true],
    ["ko", "화요일 좋아요.", true],
    ["ko", "이번 분기 매출이 궁금한데요", false],
    ["en", "Sure, I'll send it today.", true],
    ["en", "What does it cost?", false],
    ["de", "Ja, passt.", true],
    ["ja", "承知しました", true],
  ])("%s: %s", (lang, line, may) => expect(mayPromise(line, lang)).toBe(may));
});

describe("the others' voice from the speakers", () => {
  const theirs = [
    "Could you send us a quote for forty seats by Monday?",
    "화요일 10시에 다시 만날까요?",
  ];
  it.each([
    ["could you send us a quote for forty seats", true],
    ["send us a quote for forty seats by monday", true],
    ["화요일 10시에 다시 만날까요", true],
    ["Sure, I'll send it today.", false],
    ["Monday for forty seats, sure, I will do that today", false],
    ["네", false],
    ["", false],
  ])("%s", (line, echo) => expect(isTheirs(line, theirs)).toBe(echo));
});

describe("the rules in a prompt", () => {
  it("say the day, what was given already, and to make nothing up", () => {
    const rules = promiseRules(
      { now: "2026-12-24T14:24 (Thursday)", zone: "Asia/Seoul", noted: NOTED },
      "Korean",
    );
    expect(rules).toContain("2026-12-24T14:24 (Thursday), Asia/Seoul");
    expect(rules).toContain("sheet: 40석 견적서; meeting: 2차 회의");
    expect(rules).toContain("Never make up");
  });

  it("go with a translation only when a line of the person's is in it", () => {
    const context = { now: "now", zone: "z", noted: [] };
    const theirs = promptOf([{ n: 0, heard: "Hi" }], [], "en", "ko", context);
    const mine = promptOf([{ n: 0, heard: "Sure", mine: true }], [], "en", "ko", context);
    expect(theirs).not.toContain("promise");
    expect(mine).toContain("promise");
  });
});

describe("the ear", () => {
  const ear = (over: Partial<EarDeps> = {}) => {
    const noted: CallPromise[] = [];
    const ask = vi.fn(async () => ({
      value: { promise: { kind: "task", what: "자료 찾기" } },
      text: "",
    }));
    const deps: EarDeps = {
      ask: ask as never,
      lang: () => "ko",
      context: () => ({ now: "", zone: "", noted }),
      promised: (promise) => void noted.push(promise),
      ...over,
    };
    return { ear: new PromiseEar(deps), ask, noted };
  };

  it("asks only of a line promises are made with, and is idle once it read it", async () => {
    const one = ear();
    one.ear.heard("이번 분기 매출이 궁금한데요", []);
    expect(one.ask).not.toHaveBeenCalled();
    one.ear.heard("제가 찾아볼게요", ["자료가 있을까요?"]);
    await one.ear.idle();
    expect(one.noted).toEqual([{ kind: "task", what: "자료 찾기" }]);
  });

  it.each([
    ["fr", "Ça marche, à demain."],
    ["fr", "Je vous l’enverrai ce soir"],
    ["fr", "j'appellerai Paul"],
    ["fr", "Je m’en occupe"],
    ["fr", "D’accord"],
    ["fr", "nous vous rappellerons lundi"],
    ["en", "I’ll send it tonight"],
    ["en", "I'll send it tonight"],
    ["de", "Ja, ich schicke es"],
    ["ko", "내일 보내 드릴게요"],
  ] as const)("reads a promise in %s: %s", (lang, line) => {
    expect(mayPromise(line, lang)).toBe(true);
  });

  it.each([
    ["fr", "Quel temps fait-il à Lyon ?"],
    // Inside a word, "oui" is none.
    ["fr", "Le vélo est tout rouillé"],
    ["fr", "Le jouir"],
    ["en", "The billing report"],
  ] as const)("asks nothing of a line that makes none in %s: %s", (lang, line) => {
    expect(mayPromise(line, lang)).toBe(false);
  });

  it("goes on when the brain is away, and takes no more than a call prepares", async () => {
    const away = ear({ ask: () => Promise.reject(new Error("offline")) });
    away.ear.heard("보낼게요", []);
    await away.ear.idle();
    expect(away.noted).toEqual([]);
    const many = ear();
    for (let i = 0; i < 20; i++) many.ear.take({ kind: "task", what: `일 ${i}번째` });
    many.ear.take({ kind: "task", what: "일 0번째" });
    expect(many.noted).toHaveLength(MAX_PROMISES);
  });
});

describe("a promise that comes with the translation", () => {
  it("is handed over with its line, and an odd one costs only itself", async () => {
    const done = vi.fn();
    const answers = [
      { lines: [{ n: 0, text: "네, 오늘 보낼게요.", promise: { kind: "sheet", what: "견적서" } }] },
      { lines: [{ n: 1, text: "좋아요.", promise: { kind: "?", what: 3 } }] },
    ];
    const translator = new Translator(
      {
        ask: async () => ({ value: answers.shift(), text: "" }) as never,
        from: () => "en",
        to: () => "ko",
        promises: () => ({ now: "", zone: "", noted: [] }),
      },
      done,
    );
    translator.add({ n: 0, heard: "Sure, I'll send it today.", mine: true });
    await translator.idle();
    translator.add({ n: 1, heard: "Good.", mine: true });
    await translator.idle();
    expect(done.mock.calls).toEqual([
      [0, "네, 오늘 보낼게요.", { kind: "sheet", what: "견적서" }],
      [1, "좋아요.", undefined],
    ]);
  });
});
