/**
 * The rules a call is held to whatever the brain or the other side says (ADR 0966): she names no time
 * the person did not ask for or decide, tells no long number she was not given, and calls nothing
 * booked before the time was read back by one of the two and nothing in it is the other side's own
 * idea. Pure.
 */
import type { Language } from "@endue-ai/bridge";
import { clocksIn, type Face, faceOf, longNumbers } from "./clocks";
import { type Booking, type Errand, startOf } from "./errand";
import type { Decision, Line } from "./moves";

export interface Held {
  errand: Errand;
  /** The person's language: their answers are in it. */
  lang: Language;
  decided: readonly Decision[];
}

/** The times the person asked for or decided on. */
export function timesOf({ errand, lang, decided }: Held): Set<Face> {
  const asked = errand.booking ? faceOf(errand.booking.time) : undefined;
  const own = [errand.want, errand.first, ...errand.tell].flatMap((text) => [
    ...clocksIn(text, lang),
    ...clocksIn(text, errand.lang),
  ]);
  const picked = decided.flatMap(({ answer }) => clocksIn(answer, lang));
  return new Set([...(asked === undefined ? [] : [asked]), ...own, ...picked]);
}

/** Why she may not say `line`, for the brain to try again; undefined when she may. */
export function refusal(line: string, held: Held): string | undefined {
  const times = timesOf(held);
  // An errand without a time of its own (a question about opening hours) settles on none.
  if (times.size > 0 && clocksIn(line, held.errand.lang).some((at) => !times.has(at)))
    return "it names a time the person neither asked for nor decided on. Use ask to let them decide.";
  const { errand, decided } = held;
  const known = [errand.want, errand.first, errand.number, ...errand.tell]
    .concat(decided.map((d) => d.answer))
    .flatMap(longNumbers);
  if (longNumbers(line).some((n) => !known.some((k) => k.includes(n) || n.includes(k))))
    return "it tells a number that is not among the facts.";
  return undefined;
}

const part = (lang: Language, at: number, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(lang, how).format(at).toLowerCase().replace(/\.$/u, "");

/** The languages whose short weekday is said ("토", "周六"); elsewhere it is another word: "sat", "so". */
const SHORT: ReadonlySet<Language> = new Set(["ko", "ja", "zh"]);

/** Whether `text` names the day of `date`: its weekday, or its day of the month. */
export function namesDay(text: string, date: string, lang: Language): boolean {
  const at = startOf({ date, time: "12:00" });
  const said = text.toLowerCase();
  if (said.includes(part(lang, at, { weekday: "long" }))) return true;
  // One letter of it ("토") stands alone: it is in too many words else.
  const short = part(lang, at, { weekday: "short" });
  const alone = new RegExp(short.length > 1 ? short : `(?<![\\p{L}\\d])${short}(?!\\p{L})`, "u");
  if (SHORT.has(lang) && alone.test(said)) return true;
  const day = `0?${new Date(at).getDate()}`;
  // A bare number is a day only beside its month: "26 people" names none.
  const months = (["long", "short"] as const).map((month) => part(lang, at, { month }));
  const month = `(?:${months.join("|")})`;
  return new RegExp(
    `(?<!\\d)${day}(?:일|日|号|號|\\.|st|nd|rd|th|\\.? ${month})|(?:[/.-]|${month} )${day}(?!\\d)`,
    "u",
  ).test(said);
}

/** What of `booking` the person never asked for or decided: nothing when it is theirs. */
export function foreign(booking: Booking, held: Held): ("date" | "time" | "people")[] {
  const { errand, lang, decided } = held;
  const wanted = errand.booking;
  if (!wanted) return ["date", "time"];
  const face = faceOf(booking.time);
  const times = timesOf(held);
  const answers = decided.map((d) => d.answer);
  // A choice says the day it is about, or the question just before it did.
  const days = decided.flatMap((d) => [d.answer, d.question]);
  return [
    ...(booking.date === wanted.date || days.some((text) => namesDay(text, booking.date, lang))
      ? []
      : ["date" as const]),
    ...(face !== undefined && times.has(face) && sameHalf(booking, wanted)
      ? []
      : ["time" as const]),
    ...(booking.people === undefined ||
    booking.people === wanted.people ||
    answers.some((text) => new RegExp(`(?<!\\d)${booking.people}(?!\\d)`, "u").test(text))
      ? []
      : ["people" as const]),
  ];
}

/** 7:30 in the evening is not 7:30 in the morning, though both are "7시 반"; 0:30 is an hour after
 * 23:30. */
function sameHalf(a: Booking, b: Booking): boolean {
  const hours = Math.abs(startOf({ date: b.date, time: a.time }) - startOf(b)) / 3_600_000;
  return Math.min(hours, 24 - hours) < 6;
}

/** Whether they said the booking's day and time themselves, in their last lines: they read it back. */
export function readBack(booking: Booking, lines: readonly Line[], lang: Language): boolean {
  const face = faceOf(booking.time);
  const theirs: string[] = [];
  for (const line of [...lines].reverse()) {
    if (line.mine) break;
    theirs.push(line.text);
  }
  // They say it after she asked for it: what they offered before is no confirmation.
  return (
    lines.some((line) => line.mine && clocksIn(line.text, lang).includes(face ?? -1)) &&
    theirs.some((text) => clocksIn(text, lang).includes(face ?? -1)) &&
    theirs.some((text) => namesDay(text, booking.date, lang))
  );
}
