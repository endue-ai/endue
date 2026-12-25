/** The sentences of an appointment (ADR 0963), as the person reads and hears them. */
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import * as catalogs from "./catalogs";
import { friendsText } from "./copy";
import type { Span } from "./windows";
import {
  clockText,
  doneLine,
  freeLine,
  fullTime,
  knownLine,
  settleLine,
  shortTime,
  spanText,
  timesLine,
  titleOf,
} from "./words";

const LANGS = ["en", "ko", "ja", "zh", "fr", "de"] as const satisfies readonly Language[];
const on = (day: number, hour: number, minute = 0, minutes = 120): Span => {
  const start = new Date(2026, 11, day, hour, minute).getTime();
  return { start, end: start + minutes * 60_000 };
};
/** Thursday, 24 December 2026. */
const NOW = on(24, 14, 10).start;
const FREE = [on(29, 18, 30, 150), on(30, 18, 30, 150), on(31, 18, 30, 150)];
const TIMES = [on(30, 19), on(31, 19)];
const week = { from: on(28, 0).start, to: on(32, 0).start };

describe("what the two Erises say, in Korean", () => {
  it("is what the person would say", () => {
    expect(freeLine("ko", "dinner", FREE, week, NOW)).toBe("다음 주 저녁은 화 · 수 · 목이 비어요");
    // 은 or 는 goes by the word: 저녁은, 오후는.
    expect(freeLine("ko", "coffee", [on(30, 13)], week, NOW)).toBe("다음 주 오후는 수가 비어요");
    expect(timesLine("ko", FREE, TIMES)).toBe("화는 안 되고, 수 · 목 7시가 좋아요");
    expect(settleLine("ko", TIMES[0] as Span, "성수")).toBe("그럼 수요일 7시, 성수로 할게요");
    expect(settleLine("ko", on(30, 19, 30))).toBe("그럼 수요일 7시 30분으로 할게요");
    expect(fullTime("ko", TIMES[0] as Span, "성수")).toBe("12월 30일 (수) 저녁 7시, 성수");
    expect(fullTime("ko", TIMES[0] as Span, "성수", false)).toBe("12월 30일 (수) 7시, 성수");
    expect(doneLine("ko", "지민", TIMES[0] as Span, NOW, "성수")).toBe(
      "지민 님과 약속을 잡았어요. 수요일 저녁 7시, 성수예요.",
    );
    expect(doneLine("ko", "하나", on(30, 19, 30), NOW)).toBe(
      "하나 님과 약속을 잡았어요. 수요일 저녁 7시 30분이에요.",
    );
    expect(titleOf("ko", "지민", "dinner")).toBe("지민과 저녁");
    expect(titleOf("ko", "하나", "coffee")).toBe("하나와 커피");
    expect(knownLine("ko", "하나")).toContain("“하나랑 저녁");
  });

  it("says each hour apart when they differ, and when nothing suits", () => {
    expect(timesLine("ko", TIMES, [on(30, 19), on(31, 20)])).toBe("수 7시, 목 8시가 좋아요");
    expect(timesLine("ko", TIMES, TIMES)).toBe("수 · 목 7시가 좋아요");
    expect(timesLine("ko", TIMES, [])).toBe("그때는 다 안 돼요");
  });
});

describe("days", () => {
  it("are named by how near they are", () => {
    const day = (n: number) => on(n, 0).start;
    expect(spanText("ko", day(24), day(24), NOW)).toBe("오늘");
    expect(spanText("ko", day(25), day(25), NOW)).toBe("내일");
    expect(spanText("ko", day(29), day(29), NOW)).toBe("12월 29일 (화)");
    expect(spanText("ko", day(24), day(27), NOW)).toBe("이번 주");
    // Sunday to Monday is two weeks; the week after next has no word of its own.
    expect(spanText("en", day(27), day(28), NOW)).toMatch(/Dec 27\s*–\s*28/u);
    expect(spanText("en", day(35), day(38), NOW)).toMatch(/Jan 4\s*–\s*7/u);
    expect(freeLine("ko", "lunch", [on(25, 12)], { from: day(25), to: day(25) }, NOW)).toBe(
      "내일 점심은 비어 있어요",
    );
  });

  it("are dates once a weekday would name two", () => {
    const line = freeLine("en", "dinner", [on(29, 19), on(36, 19)], week, NOW);
    expect(line).toContain("12/29 · 1/5");
  });

  it("past a week say the date once it is made", () => {
    expect(shortTime("ko", on(31, 19), NOW)).toBe("12월 31일 (목) 저녁 7시");
    expect(shortTime("ko", on(30, 19), NOW)).toBe("수요일 저녁 7시");
  });
});

it("Korean says the part of the day", () => {
  const said = [0, 4, 9, 12, 15, 18, 20, 21, 23].map((h) => clockText("ko", on(30, h).start, true));
  expect(said).toEqual([
    "새벽 12시",
    "새벽 4시",
    "오전 9시",
    "오후 12시",
    "오후 3시",
    "저녁 6시",
    "저녁 8시",
    "밤 9시",
    "밤 11시",
  ]);
});

describe("every language", () => {
  it.each(LANGS)("%s has every sentence, with nothing left open", (lang) => {
    expect(Object.keys(catalogs[lang]).sort()).toEqual(Object.keys(catalogs.en).sort());
    const lines = [
      freeLine(lang, "dinner", FREE, week, NOW),
      freeLine(lang, "other", [on(25, 12)], { from: on(25, 0).start, to: on(25, 0).start }, NOW),
      timesLine(lang, FREE, TIMES),
      timesLine(lang, TIMES, TIMES),
      timesLine(lang, TIMES, []),
      settleLine(lang, TIMES[0] as Span, "성수"),
      doneLine(lang, "지민", TIMES[0] as Span, NOW, "성수"),
      knownLine(lang, "지민"),
      titleOf(lang, "지민", "call"),
      friendsText(lang, "consent", { name: "지민", slot: friendsText(lang, "slot.dinner") }),
      friendsText(lang, "request", { name: "지민", handle: "eris-b" }),
      friendsText(lang, "ask.theirs", { name: "하늘", what: "A", time: "B" }),
      friendsText(lang, "ask.times", { name: "하늘", what: "A" }),
    ];
    for (const line of lines) {
      expect(line).not.toMatch(/[{}]|undefined/u);
      expect([...line].length).toBeLessThan(170);
    }
  });
});
