/**
 * Acceptance tests of #1735 (ADR 0850): the line assembly of live subtitles. The words so far
 * replace the line they belong to and a final ends it; a final line of one or two words joins the
 * next; at most two lines show, the newest last, a long one cut at a word; a question is marked,
 * and one that names the person is marked as theirs; the transcript holds the lines that ended.
 */
import { describe, expect, it } from "vitest";
import {
  isQuestion,
  JOIN_WORDS,
  Lines,
  MAX_CHARS,
  names,
  personNames,
  SHOWN,
  tail,
  wordCount,
} from "./lines";

describe("the line assembly", () => {
  it("the words so far replace their line, and a final ends it for translation", () => {
    const lines = new Lines({ translated: true });
    expect(lines.heard(0, "We could", false)).toBeUndefined();
    expect(lines.heard(0, "We could ship it on Friday", false)).toBeUndefined();
    expect(lines.shown().map((l) => [l.heard, l.done, l.text])).toEqual([
      ["We could ship it on Friday", false, undefined],
    ]);
    const ended = lines.heard(0, "We could ship it on Friday.", true);
    expect(ended).toMatchObject({ n: 0, heard: "We could ship it on Friday.", done: true });
    // A final again, or words after it, change nothing.
    expect(lines.heard(0, "We could ship", false)).toBeUndefined();
    lines.translated(0, "금요일에 출시할 수 있어요.");
    expect(lines.shown()[0]).toMatchObject({ text: "금요일에 출시할 수 있어요.", done: true });
    expect(lines.transcript()).toEqual([
      { heard: "We could ship it on Friday.", text: "금요일에 출시할 수 있어요." },
    ]);
  });

  it("a line's final words may come after the next line's first", () => {
    const lines = new Lines({ translated: false });
    lines.heard(0, "First we review", false);
    lines.heard(1, "Then we", false);
    lines.heard(0, "First we review the plan.", true);
    expect(lines.shown().map((l) => l.text)).toEqual(["First we review the plan.", "Then we"]);
  });

  it("a final line of one or two words joins the next", () => {
    expect(JOIN_WORDS).toBe(2);
    const lines = new Lines({ translated: true });
    expect(lines.heard(0, "Okay, so", true)).toBeUndefined();
    const joined = lines.heard(1, "the launch moves to May.", true);
    expect(joined?.heard).toBe("Okay, so the launch moves to May.");
    expect(lines.shown().map((l) => l.n)).toEqual([1]);
    // One left waiting at the end is kept as it is.
    expect(lines.heard(2, "Right.", true)).toBeUndefined();
    expect(lines.end()?.heard).toBe("Right.");
  });

  it("at most two lines show, the newest last", () => {
    const lines = new Lines({ translated: false });
    for (const n of [0, 1, 2, 3]) lines.heard(n, `This is line number ${n}.`, true);
    expect(SHOWN).toBe(2);
    expect(lines.shown().map((l) => l.n)).toEqual([2, 3]);
    expect(lines.shown(2).map((l) => l.n)).toEqual([3]);
    expect(lines.transcript()).toHaveLength(4);
  });

  it("a long line shows its newest words, cut at a word", () => {
    const long = `${"word ".repeat(40)}and the end`;
    const cut = tail(long);
    expect([...cut].length).toBeLessThanOrEqual(MAX_CHARS);
    expect(cut.startsWith("…")).toBe(true);
    expect(cut.endsWith("and the end")).toBe(true);
    expect(cut.slice(1).startsWith("word")).toBe(true);
    const hangul = "가".repeat(200);
    expect([...tail(hangul)].length).toBe(MAX_CHARS);
    expect(tail("short")).toBe("short");
  });

  it("a question is marked, and one that names the person is theirs", () => {
    expect(isQuestion("Can we ship on Friday?")).toBe(true);
    expect(isQuestion("金曜日に出せますか？")).toBe(true);
    expect(isQuestion("“Is it done?”")).toBe(true);
    expect(isQuestion("We ship on Friday.")).toBe(false);
    const lines = new Lines({ translated: false, names: ["Mina"] });
    lines.heard(0, "Mina, can you send the deck?", true);
    lines.heard(1, "Does everyone agree on the date?", true);
    lines.heard(2, "Thanks everyone for joining today.", true);
    expect(lines.shown(-1).map((l) => [l.question, l.toYou])).toEqual([
      [true, false],
      [false, false],
    ]);
    const first = new Lines({ translated: false, names: ["Mina"] });
    first.heard(0, "Mina, can you send the deck?", true);
    expect(first.shown()[0]).toMatchObject({ question: true, toYou: true });
  });

  it("a translation that asks is a question too, and names are whole words", () => {
    const lines = new Lines({ translated: true, names: ["Ann", "지수"] });
    lines.heard(0, "on peut finir demain Ann", true);
    lines.translated(0, "Ann, can we finish tomorrow?");
    expect(lines.shown()[0]).toMatchObject({ question: true, toYou: true });
    expect(names("Annual review time?", ["Ann"])).toBe(false);
    expect(names("지수 씨 내일 돼요?", ["지수"])).toBe(true);
    expect(wordCount("Okay")).toBe(1);
    expect(wordCount("좋아요")).toBe(1);
  });

  // The first run asks no name (ADR 0997): the endue ID's stands for the person, when there is one.
  it("the person goes by their account's name, an older first run's and Eris's address", () => {
    expect(personNames(["Ada Lovelace", "Ada", "Countess"])).toEqual([
      "Ada Lovelace",
      "Ada",
      "Countess",
    ]);
    // Signed out and never asked: nobody is named, and no question is theirs.
    expect(personNames([undefined, undefined, undefined])).toEqual([]);
    expect(names("Ada, can you send it?", personNames([undefined, "", null]))).toBe(false);
    // A name without spaces is its own first word; one character names nobody; a setting that
    // holds something else than text is left out.
    expect(personNames(["김지우", " 김지우 ", "지"])).toEqual(["김지우"]);
    expect(personNames(["  Mina   Park  ", 7, { name: "x" }, "M"])).toEqual([
      "Mina   Park",
      "Mina",
    ]);
    expect(names("Mina, are you there?", personNames(["Mina Park"]))).toBe(true);
    expect(names("미나 씨 내일 돼요?", personNames([undefined, "미나"]))).toBe(true);
    // An overlong name is still one name, and its first word.
    const long = `${"Wolfeschlegelstein".repeat(8)} Hubert`;
    expect(personNames([long])).toEqual([long, "Wolfeschlegelstein".repeat(8)]);
  });

  it("forgetting clears every line and the transcript", () => {
    const lines = new Lines({ translated: false });
    lines.heard(0, "Something was said here.", true);
    lines.forget();
    expect(lines.shown()).toEqual([]);
    expect(lines.transcript()).toEqual([]);
  });
});
