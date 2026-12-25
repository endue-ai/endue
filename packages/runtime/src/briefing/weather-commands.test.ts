// The weather when it is asked for (ADR 0903, ADR 1002): what agents are answered, and what the desk
// says itself.
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import type { Here } from "./here";
import {
  defineWeatherCommands,
  TELL_WEATHER,
  WEATHER,
  type WeatherCommandDeps,
} from "./weather-commands";
import { HOUR, type Hour, metBody } from "./weather-fixtures";

/** Friday the 25th of December, 09:20 in Seoul. */
const NOW = Date.parse("2026-12-25T00:20:00Z");
const SEOUL: Here = {
  name: "Seoul",
  lat: 37.57,
  lon: 126.98,
  source: "network",
  approximate: true,
  timeZone: "Asia/Seoul",
};
const BUSAN = { lat: 35.18, lon: 129.08, zone: "Asia/Seoul" };

/** Warmest at 15:00 in Seoul and a degree colder each day; rain on Sunday, snow on Tuesday. */
const hours: Hour = (ms) => {
  const local = new Date(ms + 9 * HOUR);
  const day =
    Math.floor((ms + 9 * HOUR) / (24 * HOUR)) - Math.floor((NOW + 9 * HOUR) / (24 * HOUR));
  const symbol = { 0: "lightrain", 2: "snow" }[local.getUTCDay()];
  return {
    t: 8 - day - Math.abs(local.getUTCHours() - 15) / 2,
    ...(symbol ? { symbol } : {}),
  };
};

function desk(over: Partial<WeatherCommandDeps> = {}, now = NOW, of: Hour = hours) {
  const specs = new Map<string, CommandSpec>();
  const forecast = vi.fn(async () => metBody(now, of) as unknown);
  const deps: WeatherCommandDeps = {
    here: async () => SEOUL,
    find: async (name) => ({ name, lat: 35.18, lon: 129.08 }),
    forecast,
    now: () => now,
    lang: () => "ko",
    ...over,
  };
  const off = defineWeatherCommands(
    {
      define: (id, spec) => {
        specs.set(id, spec);
        return () => specs.delete(id);
      },
    },
    deps,
  );
  const run = async (id: string, args?: unknown) =>
    (await specs.get(id)?.run(args, { caller: "desk" })) as Record<string, unknown>;
  return {
    specs,
    off,
    forecast,
    ask: (args?: unknown) => run(WEATHER, args),
    tell: (args: Record<string, unknown> = {}) => run(TELL_WEATHER, { lang: "ko", ...args }),
  };
}

describe("desk.weather, for agents", () => {
  it("answers today where the person is, saying that it is about there", async () => {
    const d = desk();
    expect(await d.ask({ day: "today" })).toEqual({
      day: "today",
      place: "Seoul",
      now: 5,
      high: 8,
      low: 4,
      sky: "clear",
      source: "network",
      approximate: true,
      unit: "celsius",
    });
    expect(d.forecast).toHaveBeenCalledWith(SEOUL, true);
    expect(await d.ask()).toMatchObject({ day: "today" });
    expect(await d.ask({ day: "someday" })).toMatchObject({ day: "today" });
    d.off();
    expect(d.specs.size).toBe(0);
  });

  it("answers a later day with no temperature now, and with its date past tomorrow", async () => {
    const d = desk();
    const tomorrow = await d.ask({ day: "tomorrow" });
    expect(tomorrow).toMatchObject({ day: "tomorrow", high: 7, low: 0, sky: "clear" });
    expect(tomorrow).not.toHaveProperty("now");
    expect(tomorrow).not.toHaveProperty("date");
    expect(await d.ask({ day: "sunday" })).toMatchObject({
      day: "sunday",
      date: "2026-12-27",
      weekday: "sunday",
      sky: "rain",
    });
  });

  it("lists the days of a weekend and of a week", async () => {
    const d = desk();
    const weekend = await d.ask({ day: "weekend" });
    expect(weekend).toMatchObject({ day: "weekend", place: "Seoul", unit: "celsius" });
    expect(weekend.days).toEqual([
      { date: "2026-12-26", weekday: "saturday", high: 7, low: 0, sky: "clear" },
      { date: "2026-12-27", weekday: "sunday", high: 6, low: -1, sky: "rain" },
    ]);
    const { days } = await d.ask({ day: "week" });
    expect(days).toHaveLength(7);
    const list = days as { date: string; now?: number; sky: string }[];
    expect(list.map(({ date }) => date)).toEqual([
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);
    expect(list.filter((day) => day.now !== undefined)).toHaveLength(1);
    // Days ahead come six hours at a time: Monday's last six reach into Tuesday's snow.
    const skies = list.map(({ sky }) => sky);
    expect(skies).toEqual(["clear", "clear", "rain", "snow", "snow", "clear", "clear"]);
  });

  it("answers for a place by its name, which is not where the person is", async () => {
    const here = vi.fn(async () => SEOUL);
    const d = desk({ here });
    const busan = await d.ask({ place: " 부산 ", day: "tomorrow" });
    expect(busan).toMatchObject({ place: "부산", day: "tomorrow", high: 7 });
    expect(busan).not.toHaveProperty("source");
    expect(here).not.toHaveBeenCalled();
    expect(d.forecast).toHaveBeenCalledWith({ name: "부산", lat: 35.18, lon: 129.08 }, false);
    const none = desk({ find: async () => undefined });
    expect(await none.ask({ place: "Nowhere" })).toEqual({
      day: "today",
      weather: "unknown-place",
      place: "Nowhere",
    });
    // A name of spaces is none.
    expect(await d.ask({ place: "  " })).toMatchObject({ place: "Seoul" });
  });

  it("says unset with no place, and offline when no forecast comes", async () => {
    const lost = desk({ here: async () => undefined });
    expect(await lost.ask()).toEqual({ day: "today", weather: "unset" });
    expect(lost.forecast).not.toHaveBeenCalled();
    for (const forecast of [async () => undefined, async () => "nonsense", async () => ({})]) {
      const d = desk({ forecast });
      expect(await d.ask({ day: "week" })).toEqual({
        day: "week",
        weather: "offline",
        place: "Seoul",
        source: "network",
        approximate: true,
      });
    }
  });
});

describe("desk.weather.tell, for the desk", () => {
  it("says it in the line's language, with the place's name left open", async () => {
    const d = desk();
    expect(await d.tell()).toEqual({
      day: "today",
      place: "Seoul",
      said: "{place} 날씨는 지금 5도, 맑고 최고 8도, 최저 4도예요.",
    });
    expect((await d.tell({ day: "sunday", lang: "en" })).said).toBe(
      "Sunday, December 27 in {place}: rainy, a high of 6° and a low of -1°.",
    );
    expect(d.specs.get(TELL_WEATHER)?.agent).toBeUndefined();
  });

  it("asks nobody where a town is whose place comes with the line, and goes by its clock", async () => {
    const here = vi.fn(async () => SEOUL);
    const find = vi.fn(async () => undefined);
    const d = desk({ here, find });
    expect(await d.tell({ day: "tomorrow", at: BUSAN })).toEqual({
      day: "tomorrow",
      said: "내일 {place} 날씨는 맑고 최고 7도, 최저 0도예요.",
    });
    expect(here).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
    // In New York it is still Thursday evening.
    const newYork = { lat: 40.71, lon: -74.01, zone: "America/New_York" };
    const { said } = await d.tell({ day: "friday", at: newYork });
    expect(said).toMatch(/^12월 25일 금요일 \{place\} 날씨는/u);
  });

  it("late at night says how it is now and tomorrow, and never that there is none", async () => {
    // 23:40 in Seoul: one hour of the day is left, and it has begun.
    const late = desk({}, Date.parse("2026-12-25T14:40:00Z"));
    expect((await late.tell()).said).toBe(
      "{place} 날씨는 지금 맑고 4도예요. 내일은 맑고 최고 7도, 최저 0도예요.",
    );
    expect(await late.ask()).toMatchObject({ now: 4, high: 4, low: 4 });
    const evening = desk({}, Date.parse("2026-12-25T11:30:00Z"));
    expect((await evening.tell()).said).toMatch(/지금 6도, 맑고 최고 6도, 최저 4도예요\.$/u);
    // A minute past midnight it is another day.
    const early = desk({}, Date.parse("2026-12-25T15:01:00Z"));
    expect(await early.ask()).toMatchObject({ now: 0, high: 7 });
  });

  it("asks which town with no place, and says nothing where no forecast comes", async () => {
    const lost = await desk({ here: async () => undefined }).tell();
    expect(lost).toMatchObject({ day: "today", weather: "unset" });
    expect(lost.said).toMatch(/^어느 도시의 날씨인지 말해 주세요\./u);
    const offline = desk({ forecast: async () => undefined });
    expect(await offline.tell()).toEqual({ day: "today", place: "Seoul", weather: "offline" });
    expect(await offline.tell({ at: BUSAN })).toEqual({ day: "today", weather: "offline" });
  });
});
