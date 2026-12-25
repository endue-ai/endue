import type { Language } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { END_COMPLETE_MS, END_UNFINISHED_MS, endSilence, type LineEnd, lineEnd } from "./endpoint";

/**
 * Lines as a recogniser gives them: each word with the ms it was heard at, and how the line stands
 * at the pause after the last word.
 */
const RECORDED: { lang: Language; words: [string, number][]; is: LineEnd }[] = [
  {
    lang: "ko",
    words: [
      ["메일", 0],
      ["보내줘", 420],
    ],
    is: "complete",
  },
  {
    lang: "ko",
    words: [
      ["오늘", 0],
      ["일정", 380],
      ["알려줘", 760],
    ],
    is: "complete",
  },
  {
    lang: "ko",
    words: [
      ["화면", 0],
      ["밝기", 400],
      ["좀", 720],
      ["낮춰요", 900],
    ],
    is: "complete",
  },
  {
    lang: "ko",
    words: [
      ["회의", 0],
      ["몇", 350],
      ["시에", 520],
      ["합니까", 800],
    ],
    is: "complete",
  },
  {
    lang: "ko",
    words: [
      ["메일", 0],
      ["쓰고", 380],
      ["그리고", 820],
    ],
    is: "unfinished",
  },
  { lang: "ko", words: [["사진을", 0]], is: "unfinished" },
  {
    lang: "ko",
    words: [
      ["내일", 0],
      ["비", 300],
      ["오면", 480],
    ],
    is: "unfinished",
  },
  { lang: "ko", words: [["바쁘니까", 0]], is: "unfinished" },
  {
    lang: "ko",
    words: [
      ["새", 0],
      ["문서", 260],
    ],
    is: "unsure",
  },
  {
    lang: "en",
    words: [
      ["open", 0],
      ["mail", 300],
    ],
    is: "complete",
  },
  {
    lang: "en",
    words: [
      ["what's", 0],
      ["on", 260],
      ["today?", 400],
    ],
    is: "complete",
  },
  {
    lang: "en",
    words: [
      ["write", 0],
      ["to", 240],
      ["Mina", 380],
      ["and", 700],
    ],
    is: "unfinished",
  },
  {
    lang: "en",
    words: [
      ["send", 0],
      ["it", 200],
      ["to", 330],
      ["the,", 480],
    ],
    is: "unfinished",
  },
  {
    lang: "ja",
    words: [
      ["メールを", 0],
      ["開いてください", 500],
    ],
    is: "complete",
  },
  { lang: "ja", words: [["メールを", 0]], is: "unfinished" },
  {
    lang: "zh",
    words: [
      ["打开", 0],
      ["邮件", 300],
      ["吧", 560],
    ],
    is: "complete",
  },
  {
    lang: "zh",
    words: [
      ["打开", 0],
      ["邮件", 300],
      ["然后", 600],
    ],
    is: "unfinished",
  },
  {
    lang: "fr",
    words: [
      ["ouvre", 0],
      ["mes", 260],
      ["mails", 400],
    ],
    is: "complete",
  },
  {
    lang: "fr",
    words: [
      ["ouvre", 0],
      ["le", 260],
    ],
    is: "unfinished",
  },
  {
    lang: "de",
    words: [
      ["öffne", 0],
      ["die", 260],
      ["Mail", 420],
    ],
    is: "complete",
  },
  {
    lang: "de",
    words: [
      ["öffne", 0],
      ["die", 260],
    ],
    is: "unfinished",
  },
];

/** The words so far at the pause, as the recogniser's interim stands. */
const heard = (lang: Language, words: [string, number][]) =>
  words.map(([word]) => word).join(lang === "ja" || lang === "zh" ? "" : " ");

describe("the end of a line", () => {
  test("a complete line ends after a short pause and an unfinished one waits", () => {
    for (const line of RECORDED) {
      const text = heard(line.lang, line.words);
      expect([text, lineEnd(text, line.lang)]).toEqual([text, line.is]);
      const pause = endSilence(text, line.lang);
      if (line.is === "complete") expect(pause).toBeLessThanOrEqual(400);
      else if (line.is === "unfinished") expect(pause).toBeGreaterThanOrEqual(1500);
      else {
        expect(pause).toBeGreaterThan(END_COMPLETE_MS);
        expect(pause).toBeLessThan(END_UNFINISHED_MS);
      }
    }
  });

  test("no words yet, or a trailing comma or ellipsis, never ends on the short pause", () => {
    expect(lineEnd("", "ko")).toBe("unsure");
    expect(lineEnd("메일 보내고,", "ko")).toBe("unfinished");
    expect(lineEnd("open the…", "en")).toBe("unfinished");
    expect(lineEnd("open mail.", "en")).toBe("complete");
  });
});

test("short Korean schedule queries finish early, continuations stay open", () => {
  expect(endSilence("내일 아침 일정", "ko")).toBe(END_COMPLETE_MS);
  expect(endSilence("내일 아침 일정 보고 그리고", "ko")).toBe(END_UNFINISHED_MS);
  expect(lineEnd("내일 아침 일정 말고", "ko")).toBe("unfinished");
});
