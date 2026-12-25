/**
 * The weather in her words (ADR 0626, ADR 1002): a sentence for a day, another for the day after it, and
 * for a week its highs and lows and the days with rain, snow or storms. Pure.
 */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type BriefingKey, briefingText } from "./copy";
import type { Forecast, Sky } from "./types";
import type { Day, Span } from "./weather-days";
import { separatorOf } from "./words";

/** The weather of one day of a place. */
export interface DayTold extends Omit<Forecast, "place"> {
  span: Span;
}

/** The skies a week's days are named for. */
const WET = ["rain", "snow", "storm"] as const satisfies readonly Sky[];

/** A number of degrees as it is said: "영하 7", "-7". */
export const degrees = (lang: Language, n: number): string =>
  n < 0 ? briefingText(lang, "degrees.below", { n: -n }) : String(n);

const inWords = (lang: Language, forecast: Omit<Forecast, "place">): MessageParams => ({
  ...(forecast.now === undefined ? {} : { now: degrees(lang, forecast.now) }),
  high: degrees(lang, forecast.high),
  low: degrees(lang, forecast.low),
  sky: briefingText(lang, `sky.${forecast.sky}`),
});

/** How it is now, and the high and low of what is left of the day. */
export const nowLine = (lang: Language, forecast: Forecast): string =>
  briefingText(lang, "weather.now", { place: forecast.place, ...inWords(lang, forecast) });

/** The weather of a later day, which goes by `day`. */
function dayLine(lang: Language, forecast: Forecast, day: string): string {
  const said = { day: capital(lang, day), place: forecast.place, ...inWords(lang, forecast) };
  return briefingText(lang, "weather.day", said);
}

export const tomorrowLine = (lang: Language, forecast: Forecast): string =>
  dayLine(lang, forecast, briefingText(lang, "day.tomorrow"));

/** `text` as a sentence begins with it. */
const capital = (lang: Language, text: string): string =>
  text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);

/** What a day is called: its date, and only a weekday where `short`. */
function called(lang: Language, { from, to }: Span, zone?: string, short = false): string {
  const date = new Intl.DateTimeFormat(lang, {
    weekday: "long",
    ...(short ? {} : { month: "long", day: "numeric" }),
    ...(zone ? { timeZone: zone } : {}),
  });
  return date.format((from + to) / 2);
}

function week(lang: Language, place: string, days: readonly DayTold[], zone?: string): string {
  const range = (of: (day: DayTold) => number) => {
    const all = days.map(of);
    const [from, to] = [Math.min(...all), Math.max(...all)];
    const said = { from: degrees(lang, from), to: degrees(lang, to) };
    return briefingText(lang, from === to ? "degrees.one" : "degrees.range", said);
  };
  const named = ({ span }: DayTold) =>
    span.ahead === 0 ? briefingText(lang, "day.today") : called(lang, span, zone, true);
  const wet = WET.flatMap((sky) => {
    const its = days.filter((day) => day.sky === sky).map(named);
    if (its.length === 0) return [];
    if (its.length === days.length) return [briefingText(lang, `weather.every.${sky}`)];
    // With no word before the last one: Korean's own ("및") is not said aloud.
    return [briefingText(lang, `weather.days.${sky}`, { days: its.join(separatorOf(lang)) })];
  });
  const highs = range((day) => day.high);
  const lows = range((day) => day.low);
  return [
    briefingText(lang, "weather.week", { place, count: days.length, highs, lows }),
    ...(wet.length > 0 ? wet : [briefingText(lang, "weather.dry")]),
  ].join(" ");
}

const NAMED: Partial<Record<Day, BriefingKey>> = {
  tomorrow: "day.tomorrow",
  "after-tomorrow": "day.after",
};

/**
 * What she says of `days`, which were asked for as `day`: at least one, in their order. `place` is named
 * once, and `zone` is its clock. With tomorrow after what is left of today, today is only how it is now.
 */
export function weatherSaid(
  lang: Language,
  day: Day,
  place: string,
  days: readonly DayTold[],
  zone?: string,
): string {
  const [first, second] = days;
  if (!first) return "";
  if (day === "week") return week(lang, place, days, zone);
  const forecast = { ...first, place };
  const { span } = first;
  const name = NAMED[day];
  const alone = second !== undefined && day === "today";
  const said = alone
    ? briefingText(lang, "weather.only", { place, ...inWords(lang, first) })
    : span.ahead === 0
      ? nowLine(lang, forecast)
      : dayLine(lang, forecast, name ? briefingText(lang, name) : called(lang, span, zone));
  if (!second) return said;
  const next = alone ? briefingText(lang, "day.tomorrow") : called(lang, second.span, zone, true);
  const then = { day: capital(lang, next), ...inWords(lang, second) };
  return `${said} ${briefingText(lang, "weather.then", then)}`;
}
