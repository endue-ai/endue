// endue AI speaks at most 240 characters at once and answers 400 to more, the code it also answers
// for a language it does not have: her sentences are cut to fit before they are asked for, where a
// clause or a word ends, and the pieces still say the whole sentence, in order. Her reply's long
// first sentence is cut once more, where a clause ends, so her first sound comes sooner.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { sentences } from "./cloud-voice";
import { FIRST_REST_TIMES, firstPieces, MAX_SPEECH_CHARS, pieces } from "./speech-pieces";

const MAX = MAX_SPEECH_CHARS;
/** The words of `parts`, spaces aside: what the pieces say against what the sentence said. */
const bare = (parts: string | string[]) => [parts].flat().join("").replace(/\s+/g, "");

describe("pieces", () => {
  it("is the limit the core refuses past, which is endue AI's", () => {
    const root = join(import.meta.dirname, "../../../..");
    const rust = readFileSync(join(root, "crates/desk-platform/src/voice.rs"), "utf8");
    expect(rust.match(/pub const MAX_SPEECH_CHARS: usize = (\d+);/)?.[1]).toBe(String(MAX));
    expect(MAX).toBe(240);
  });

  it("leaves a sentence that fits as it is", () => {
    expect(pieces("  Hi there.  ", "en")).toEqual(["Hi there."]);
    expect(pieces("가".repeat(MAX), "ko")).toEqual(["가".repeat(MAX)]);
    expect(pieces("", "en")).toEqual([]);
    expect(pieces("   ", "en")).toEqual([]);
  });

  it("cuts one character over the limit into two that fit", () => {
    const text = `${"word ".repeat(48)}x`;
    expect(text.trim().length).toBe(MAX + 1);
    const out = pieces(text, "en");
    expect(out).toHaveLength(2);
    expect(out.every((p) => p.length <= MAX)).toBe(true);
    expect(bare(out)).toBe(bare(text));
  });

  it.each([
    [
      "en",
      `${"We looked at the list ".repeat(5)}together, and then ${"we went on reading ".repeat(9)}`,
      "together,",
    ],
    [
      "ko",
      `${"오늘 오후 회의 자료를 ".repeat(8)}정리했고 ${"내일 아침에는 발표 연습을 ".repeat(12)}할게요.`,
      "정리했고",
    ],
    [
      "ja",
      `${"今日は会議の資料を読み".repeat(9)}、${"明日の朝は発表の練習をします".repeat(14)}。`,
      "読み、",
    ],
    [
      "zh",
      `${"我们今天下午整理了会议资料".repeat(9)}，${"明天早上练习发表".repeat(18)}。`,
      "资料，",
    ],
    [
      "de",
      `${"Wir haben heute die Unterlagen ".repeat(4)}gelesen; ${"morgen üben wir den Vortrag ".repeat(8)}`,
      "gelesen;",
    ],
  ])("cuts a %s sentence where its clause ends", (lang, text, ending) => {
    const out = pieces(text, lang);
    expect(out.length).toBeGreaterThan(1);
    expect(out[0]?.endsWith(ending)).toBe(true);
    expect(out.every((p) => p.length <= MAX)).toBe(true);
    expect(bare(out)).toBe(bare(text));
  });

  it("cuts between words where no clause ends late enough", () => {
    // A comma in the first third would leave a scrap: a word boundary near the limit is taken.
    const text = `Yes, ${"Donaudampfschifffahrt ".repeat(14)}`;
    const out = pieces(text, "de");
    expect(out[0]?.startsWith("Yes, Donau")).toBe(true);
    expect(out[0]?.length).toBeGreaterThan(MAX / 2);
    for (const p of out) expect(p).toMatch(/^(Yes, )?(Donaudampfschifffahrt ?)+$/);
  });

  it("cuts between characters, never inside one, where nothing else ends", () => {
    const run = "가".repeat(MAX * 2 + 7);
    expect(pieces(run, "ko").map((p) => p.length)).toEqual([MAX, MAX, 7]);
    // An emoji is two code units: a cut never parts them.
    const emoji = "a😀".repeat(MAX);
    const out = pieces(emoji, "zz");
    expect(out.join("")).toBe(emoji);
    for (const p of out) {
      expect(p.length).toBeLessThanOrEqual(MAX);
      expect(p).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
    }
  });

  it("cuts to a shorter limit when asked", () => {
    const text = "첫 번째로 자료를 읽고 두 번째로 정리하고 세 번째로 발표해요.";
    const out = pieces(text, "ko", 20);
    expect(out.every((p) => p.length <= 20)).toBe(true);
    expect(bare(out)).toBe(bare(text));
  });

  it.each(LANGUAGES.flatMap((lang) => [200, 241, 480, 999, 2000].map((n) => [lang, n] as const)))(
    "every piece of a %s reply %d long fits and nothing is lost",
    (lang, n) => {
      const words = [
        "회의",
        "資料を",
        "下午",
        "Vortrag",
        "réunion",
        "list,",
        "그리고",
        "、",
        "😀",
        "3.5",
      ];
      let text = "";
      for (let i = 0; text.length < n; i++) text += `${words[(i * 7 + n) % words.length]} `;
      const out = sentences(text.slice(0, n), lang);
      expect(out.every((p) => p.length > 0 && p.length <= MAX)).toBe(true);
      expect(bare(out)).toBe(bare(text.slice(0, n)));
    },
  );
});

describe("firstPieces", () => {
  // As cloud voice asks in English: 4 s and 1.2 s at 62 ms a character.
  const MAX_EN = 64;
  const LEAST_EN = 20;

  it("leaves a first sentence that is short enough as it is", () => {
    expect(firstPieces("You have a meeting at nine tomorrow.", MAX_EN, LEAST_EN)).toEqual([
      "You have a meeting at nine tomorrow.",
    ]);
    const edge = `${"a".repeat(MAX_EN - 1)}.`;
    expect(firstPieces(edge, MAX_EN, LEAST_EN)).toEqual([edge]);
  });

  it("cuts once, at the last clause end within the limit that leaves enough on each side", () => {
    const text =
      "Your afternoon has three things on it: the design review at two, the deploy check at four, and dinner at six.";
    expect(firstPieces(text, MAX_EN, LEAST_EN)).toEqual([
      "Your afternoon has three things on it: the design review at two,",
      "the deploy check at four, and dinner at six.",
    ]);
  });

  it("does not cut so early or so late that one side is a word or two", () => {
    // "Sure," is too short to say alone; the clause after it ends past the limit.
    const text =
      "Sure, I checked the windows that are open right now and there are two terminals and one browser.";
    expect(firstPieces(text, MAX_EN, LEAST_EN)).toEqual([text]);
    const late = `${"word ".repeat(10).trim()}, the end.`;
    expect(firstPieces(late, 40, LEAST_EN)).toEqual([late]);
  });

  it("never cuts between words where no clause ends", () => {
    const text = `${"plain ".repeat(20).trim()}.`;
    expect(firstPieces(text, MAX_EN, LEAST_EN)).toEqual([text]);
  });

  it("keeps the rest within four times the first piece, so it is ready before that has played", () => {
    expect(FIRST_REST_TIMES).toBe(4);
    const head = "I looked through the folder,";
    const fits = `${head} ${"and found a file ".repeat(6).trim()}.`;
    expect(firstPieces(fits, MAX_EN, LEAST_EN)).toEqual([head, fits.slice(head.length + 1)]);
    const over = `${head} ${"and found a file ".repeat(7).trim()}.`;
    expect(over.length - head.length).toBeGreaterThan(FIRST_REST_TIMES * head.length);
    expect(firstPieces(over, MAX_EN, LEAST_EN)).toEqual([over]);
  });

  it("cuts Korean where a clause ends, and Japanese after its comma, saying every word once", () => {
    // Korean at 140 ms a character: 28 and 9.
    const ko = "네, 지금 열려 있는 창을 확인해 보니까 터미널이 두 개, 브라우저가 하나 있어요.";
    const koCut = firstPieces(ko, 28, 9);
    expect(koCut).toEqual([
      "네, 지금 열려 있는 창을 확인해 보니까",
      "터미널이 두 개, 브라우저가 하나 있어요.",
    ]);
    expect(bare(koCut)).toBe(bare(ko));
    // Japanese at 120 ms a character: 33 and 10.
    const ja = "ファイルはダウンロードフォルダにあって、大きさは三メガバイトくらいです。";
    const jaCut = firstPieces(ja, 33, 10);
    expect(jaCut).toEqual([
      "ファイルはダウンロードフォルダにあって、",
      "大きさは三メガバイトくらいです。",
    ]);
    expect(bare(jaCut)).toBe(bare(ja));
  });
});
