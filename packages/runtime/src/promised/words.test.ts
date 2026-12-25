/**
 * The person's answers in the question's own words, Korean's particles, and the promise's times in
 * words (ADR 0951): a send with a not in it is never a yes, in any of the desk's languages.
 */
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import * as catalogs from "./catalogs";
import { promisedText, thingsText } from "./copy";
import { shortWhen, whenText } from "./invite";
import { reads } from "./says";

describe("an answer to whether to send", () => {
  it.each<[Language, string]>([
    ["ko", "둘 다 보내"],
    ["ko", "응, 보내줘!"],
    ["ko", "보내"],
    ["ko", "지금 다 보내 줘"],
    ["ko", "send both"],
    ["en", "Send them all"],
    ["en", "yes, send it"],
    ["ja", "両方送って"],
    ["zh", "都发送吧"],
    ["fr", "envoie les deux"],
    ["de", "schick beide ab"],
  ])("%s: %s goes ahead", (lang, line) => expect(reads(line, lang)).toBe("yes"));

  it.each<[Language, string]>([
    ["ko", "먼저 볼게요"],
    ["ko", "보고 보낼게"],
    ["ko", "보내지 마"],
    ["ko", "안 보내"],
    ["ko", "아직 보내지 말아 줘"],
    ["en", "don't send it"],
    ["en", "let me look first"],
    ["ja", "送らないで"],
    ["zh", "先看看"],
    ["zh", "不要发送"],
    ["fr", "n'envoie pas"],
    ["de", "nicht senden"],
  ])("%s: %s does not", (lang, line) => expect(reads(line, lang)).toBe("no"));

  it.each<[Language, string]>([
    ["ko", ""],
    ["ko", "…"],
    ["ko", "응"],
    ["ko", "잠깐"],
    ["ko", "지난주에 보낸 견적서가 어디 있는지 찾아서 요약해 주고 그다음에 보내"],
    ["ko", "내일 날씨 어때"],
    ["en", "send a message to my mother"],
  ])("%s: %s is no answer of its own", (lang, line) => expect(reads(line, lang)).toBeUndefined());
});

describe("things in a sentence", () => {
  it.each<[string[], string]>([
    [["견적서"], "견적서를"],
    [["견적서", "회의 초대"], "견적서와 회의 초대를"],
    [["도면", "계획안", "Q3"], "도면, 계획안과 Q3을"],
    [["40석 견적서 (초안)"], "40석 견적서 (초안)을"],
  ])("%j", (things, text) => expect(thingsText("ko", things)).toBe(text));

  it("lists them as each other language does", () => {
    const things = ["the quote", "the meeting invitation"];
    expect(thingsText("en", things)).toBe("the quote and the meeting invitation");
    expect(thingsText("fr", ["le devis", "l'invitation"])).toBe("le devis et l'invitation");
  });
});

describe("the words", () => {
  it("say the hour, and the minutes only where there are some", () => {
    const at = (h: number, m: number) => new Date(2026, 11, 29, h, m).getTime();
    expect(whenText("ko", at(10, 0))).toBe("12월 29일 (화) 오전 10시");
    expect(whenText("ko", at(14, 30))).toMatch(/오후 2:30/u);
    expect(whenText("en", at(10, 0))).toMatch(/^Tue, December 29.*10\sAM$/u);
    expect(shortWhen("ko", at(9, 5))).toBe("12월 29일 (화) 09:05");
    expect(shortWhen("ko", at(0, 0))).toBe("12월 29일 (화) 00:00");
  });

  it("are the same in every language, with the same places to fill", () => {
    const holes = (value: unknown) =>
      [...new Set(JSON.stringify(value).match(/\{\w+\}/gu) ?? [])].sort();
    const en = catalogs.en as Record<string, unknown>;
    for (const words of Object.values(catalogs) as Record<string, unknown>[]) {
      expect(Object.keys(words)).toEqual(Object.keys(en));
      for (const [key, value] of Object.entries(words))
        expect(holes(value)).toEqual(holes(en[key]));
    }
    expect(promisedText("en", "ask", { count: 1 })).toContain("the one thing");
    expect(promisedText("en", "ask", { count: 2 })).toContain("the 2 things");
  });
});
