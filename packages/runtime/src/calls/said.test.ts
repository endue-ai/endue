/** How a call's booking and its length are said, in every language of the desk (ADR 0966). */
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { bookedLine, bookingSaid, clockSaid, lengthSaid, placeSaid, whenSaid } from "./said";
import { NOW } from "./talk-test";

const BOOKING = { date: "2026-12-26", time: "19:30", people: 4, name: "이하늘", note: "룸" };
const LANGS: Language[] = ["ko", "en", "ja", "zh", "fr", "de"];

describe("a booking in words", () => {
  it("is said as on the phone, day, time, people and name", () => {
    expect(bookingSaid("ko", BOOKING, NOW)).toBe("토요일 저녁 7시 반, 4명, 이하늘 이름으로");
    expect(bookingSaid("ko", { date: "2026-12-26", time: "19:00" }, NOW)).toBe("토요일 저녁 7시");
    expect(bookedLine("ko", BOOKING, NOW)).toContain("토요일 저녁 7시 반");
  });

  it.each(LANGS)("names day, time, people and name in %s, with no hole in it", (lang) => {
    const said = bookingSaid(lang, BOOKING, NOW);
    expect(said).toContain("이하늘");
    expect(said).toMatch(/4/u);
    for (const line of [
      said,
      bookedLine(lang, BOOKING, NOW),
      bookedLine(lang, { ...BOOKING, note: undefined }, NOW),
    ])
      expect(line).not.toMatch(/[{}]|undefined|NaN/u);
  });

  it("says the date once a weekday alone could be another week", () => {
    const at = (date: string) => whenSaid("ko", { date, time: "19:00" }, NOW);
    expect(at("2026-12-30")).toBe("수요일 저녁 7시");
    expect(at("2026-12-31")).toContain("12월 31일");
    expect(at("2027-01-07")).toContain("1월 7일");
  });

  it("names the place with where it is, or alone", () => {
    expect(placeSaid("ko", { who: "소담", where: "을지로" })).toContain("을지로");
    expect(placeSaid("ko", { who: "소담" })).toBe("소담");
  });
});

describe("a call's length and clock", () => {
  it("at every edge", () => {
    expect([0, 400, 59_499, 60_000, 64_000].map((ms) => lengthSaid("ko", ms))).toEqual([
      "1초",
      "1초",
      "59초",
      "1분",
      "1분 4초",
    ]);
    expect([-1, 0, 999, 7000, 59_999, 750_000, 900_000].map(clockSaid)).toEqual([
      "0:00",
      "0:00",
      "0:00",
      "0:07",
      "0:59",
      "12:30",
      "15:00",
    ]);
  });
});
