// The weather in her words (ADR 1002), in the desk's six languages.
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { Sky } from "./types";
import { type Day, spansOf } from "./weather-days";
import { type DayTold, degrees, weatherSaid } from "./weather-said";

const ZONE = "Asia/Seoul";
/** Friday the 25th of December, 09:20 in Seoul. */
const NOW = Date.parse("2026-12-25T00:20:00Z");

const day = (sky: Sky, high: number, low: number, now?: number) => ({
  sky,
  high,
  low,
  ...(now === undefined ? {} : { now }),
});

/** What she says of `day`, the forecast of each of its days being the next of `skies`. */
function said(lang: Language, asked: Day, days: Omit<DayTold, "span">[], place = "서울") {
  const spans = spansOf(asked, NOW, ZONE);
  const told = days.flatMap((one, i) => {
    const span = spans[i];
    return span ? [{ span, ...one }] : [];
  });
  return weatherSaid(lang, asked, place, told, ZONE);
}

describe("the weather in her words", () => {
  it("says how it is now and the rest of today", () => {
    expect(said("ko", "today", [day("clear", 8, -1, 3)])).toBe(
      "서울 날씨는 지금 3도, 맑고 최고 8도, 최저 영하 1도예요.",
    );
    expect(said("en", "today", [day("rain", 8, -1, 3)], "Seoul")).toBe(
      "In Seoul it is 3° and rainy now, with a high of 8° and a low of -1°.",
    );
  });

  it("says a later day by the word it goes by, else by its date", () => {
    const one = [day("snow", 0, -7)];
    expect(said("ko", "tomorrow", one)).toBe(
      "내일 서울 날씨는 눈이 오고 최고 0도, 최저 영하 7도예요.",
    );
    expect(said("ko", "after-tomorrow", one)).toBe(
      "모레 서울 날씨는 눈이 오고 최고 0도, 최저 영하 7도예요.",
    );
    expect(said("ko", "monday", one)).toBe(
      "12월 28일 월요일 서울 날씨는 눈이 오고 최고 0도, 최저 영하 7도예요.",
    );
    const inEach = (asked: Day) =>
      Object.fromEntries(LANGUAGES.map((lang) => [lang, said(lang, asked, one, "Seoul")]));
    expect(inEach("tomorrow")).toEqual({
      en: "Tomorrow in Seoul: snowy, a high of 0° and a low of -7°.",
      ko: "내일 Seoul 날씨는 눈이 오고 최고 0도, 최저 영하 7도예요.",
      ja: "明日のSeoulは雪、最高0度、最低マイナス7度です。",
      zh: "明天Seoul有雪，最高0度，最低零下7度。",
      fr: "Demain à Seoul : temps neigeux, maximum 0°, minimum -7°.",
      de: "Morgen in Seoul: verschneit, höchstens 0°, mindestens -7°.",
    });
    expect(inEach("monday")).toEqual({
      en: "Monday, December 28 in Seoul: snowy, a high of 0° and a low of -7°.",
      ko: "12월 28일 월요일 Seoul 날씨는 눈이 오고 최고 0도, 최저 영하 7도예요.",
      ja: "12月28日月曜日のSeoulは雪、最高0度、最低マイナス7度です。",
      zh: "12月28日星期一Seoul有雪，最高0度，最低零下7度。",
      fr: "Lundi 28 décembre à Seoul : temps neigeux, maximum 0°, minimum -7°.",
      de: "Montag, 28. Dezember in Seoul: verschneit, höchstens 0°, mindestens -7°.",
    });
  });

  it("says a weekday that is today as today, and a weekend's two days with the place once", () => {
    expect(said("ko", "friday", [day("clear", 8, 1, 3)])).toBe(
      "서울 날씨는 지금 3도, 맑고 최고 8도, 최저 1도예요.",
    );
    const two = [day("cloudy", 5, -3), day("rain", 4, 1)];
    expect(said("ko", "weekend", two)).toBe(
      "12월 26일 토요일 서울 날씨는 흐리고 최고 5도, 최저 영하 3도예요. 일요일은 비가 오고 최고 4도, 최저 1도예요.",
    );
    expect(said("en", "weekend", two, "Seoul")).toBe(
      "Saturday, December 26 in Seoul: cloudy, a high of 5° and a low of -3°. Sunday: rainy, a high of 4° and a low of 1°.",
    );
    expect(said("fr", "weekend", two, "Séoul")).toContain("Dimanche : temps pluvieux");
    // The forecast reached only the first of them.
    expect(said("ko", "weekend", two.slice(0, 1))).not.toContain("일요일");
  });

  it("late in the day says how it is now, and tomorrow", () => {
    const late = (lang: Language) => {
      const spans = [...spansOf("today", NOW, ZONE), ...spansOf("tomorrow", NOW, ZONE)];
      const days = [day("clear", -2, -2, -2), day("partly", 5, -3)];
      const told = spans.map((span, i) => ({ span, ...(days[i] as Omit<DayTold, "span">) }));
      return weatherSaid(lang, "today", "서울", told, ZONE);
    };
    expect(late("ko")).toBe(
      "서울 날씨는 지금 맑고 영하 2도예요. 내일은 구름이 조금 있고 최고 5도, 최저 영하 3도예요.",
    );
    expect(late("en")).toBe(
      "In 서울 it is -2° and clear now. Tomorrow: partly cloudy, a high of 5° and a low of -3°.",
    );
    for (const lang of LANGUAGES) expect(late(lang).match(/서울/gu), lang).toHaveLength(1);
  });

  it("sums a week up: its highs, its lows and the days with rain, snow or storms", () => {
    const week = (skies: Sky[], high = (i: number) => i) =>
      skies.map((sky, i) => day(sky, high(i), high(i) - 5));
    const mixed = week(["rain", "clear", "snow", "rain", "fog", "partly", "storm"]);
    expect(said("ko", "week", mixed)).toBe(
      "앞으로 7일 서울 날씨는 최고 0도에서 6도, 최저 영하 5도에서 1도예요. 비 오는 날은 오늘, 월요일이에요. 눈 오는 날은 일요일이에요. 천둥번개가 치는 날은 목요일이에요.",
    );
    expect(said("en", "week", mixed, "Seoul")).toBe(
      "The next 7 days in Seoul: highs of 0° to 6°, lows of -5° to 1°. Days with rain: today, Monday. Days with snow: Sunday. Days with storms: Thursday.",
    );
    const dry = week(Array<Sky>(7).fill("clear"), () => 4);
    expect(said("ko", "week", dry)).toBe(
      "앞으로 7일 서울 날씨는 최고 4도, 최저 영하 1도예요. 비나 눈은 오지 않아요.",
    );
    const wet = week(Array<Sky>(7).fill("rain"));
    expect(said("ko", "week", wet)).toContain("내내 비가 와요.");
    expect(said("ko", "week", wet)).not.toContain("오늘");
    // A forecast that ends before the week does says how many days it tells of.
    expect(said("ko", "week", mixed.slice(0, 5))).toContain("앞으로 5일 서울");
  });

  it("leaves nothing open in any language, and says a degree below zero as people do", () => {
    const week = Array.from({ length: 7 }, (_, i) =>
      day((["rain", "snow", "storm"] as const)[i % 3] ?? "rain", i - 3, i - 9, i - 5),
    );
    for (const lang of LANGUAGES) {
      for (const asked of ["today", "tomorrow", "week", "weekend", "sunday"] as const) {
        const text = said(lang, asked, week, "Reykjavík");
        expect(text, `${lang} ${asked}`).not.toMatch(/[{}]|undefined|NaN|briefing\./u);
        expect(text.match(/Reykjavík/gu), `${lang} ${asked}`).toHaveLength(1);
      }
      expect(degrees(lang, 0)).toBe("0");
    }
    expect([degrees("ko", -7), degrees("ja", -7), degrees("en", -7)]).toEqual([
      "영하 7",
      "マイナス7",
      "-7",
    ]);
    expect(weatherSaid("ko", "today", "서울", [])).toBe("");
  });
});
