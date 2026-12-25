/**
 * What a call is for (ADR 0966), as the person said it and the brain read it, checked here: whom she
 * calls, what she wants of them, a booking's date, time and people where it is one, and the few
 * facts she may tell. What is not in it she may not say, and what differs from it she asks about.
 */
import type { Language } from "@endue-ai/bridge";
import { faceOf } from "./clocks";

/** What a booking says: a day and a time on the person's clock, for how many, in whose name. */
export interface Booking {
  /** YYYY-MM-DD. */
  date: string;
  /** HH:MM. */
  time: string;
  people?: number;
  name?: string;
  /** What else it holds, in a word or two in the person's language: "룸". */
  note?: string;
}

export interface Errand {
  /** Whom she calls, as people call them: "소담". */
  who: string;
  /** Where that is, in a word: "을지로". */
  where?: string;
  number: string;
  /** Where the number was found: the site's name, or the person's contacts. */
  from?: string;
  /** The language they speak there. */
  lang: Language;
  /** What she calls for, in a sentence, with the person's wishes. */
  want: string;
  /** Her first request, right after she said who she is, in `lang`. */
  first: string;
  booking?: Booking;
  /** What the booking is called in the calendar: "연말 모임". */
  title?: string;
  /** Facts she may tell when they ask, and nothing else about the person. */
  tell: string[];
}

export const LANGS: readonly Language[] = ["ko", "en", "ja", "zh", "fr", "de"];
/** The most people a booking is made for. */
const PEOPLE_MOST = 200;
/** The most facts she may tell. */
const TELL_MOST = 8;

/** One line of `value`, at most `max` characters, without what the island would draw as marks. */
export function words(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const line = value
    .replace(/[*_`<>[\]]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  return [...line].slice(0, max).join("");
}

/** Whether `date` is a day there is. */
export function isDay(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const day = new Date(y, m - 1, d);
  return day.getMonth() === m - 1 && day.getDate() === d;
}

/** The moment `booking` begins, on the person's clock. */
export function startOf({ date, time }: Pick<Booking, "date" | "time">): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  return new Date(y, m - 1, d, hour, minute).getTime();
}

/** `value` as a booking, or undefined where it has no day and time. */
export function bookingOf(value: unknown): Booking | undefined {
  const given = (value ?? {}) as Record<string, unknown>;
  const { date, time, people } = given;
  if (!isDay(date) || typeof time !== "string" || faceOf(time) === undefined) return undefined;
  const [name, note] = [words(given.name, 40), words(given.note, 40)];
  const many =
    typeof people === "number" && Number.isInteger(people) && people > 0 && people <= PEOPLE_MOST;
  return {
    date,
    time,
    ...(many ? { people } : {}),
    ...(name ? { name } : {}),
    ...(note ? { note } : {}),
  };
}

/** What the brain gave, read; it hears what is wrong with it. `lang` is the desk's language. */
export function readErrand(args: unknown, lang: Language, now: number): Errand {
  const given = (args ?? {}) as Record<string, unknown>;
  const who = words(given.who, 40);
  if (!who) throw new Error("who is the place or the person to call.");
  const want = words(given.want, 400);
  if (!want) throw new Error("want is what to call for, in one sentence.");
  const booking = bookingOf(given.booking);
  if (given.booking !== undefined && !booking)
    throw new Error("booking has a date (2026-12-26) and a time (19:00).");
  if (booking && startOf(booking) <= now) throw new Error("The booking's time is over.");
  const spoken = LANGS.find((l) => l === given.lang) ?? lang;
  const first = words(given.first, 200);
  if (!first) throw new Error("first is what to ask first on the phone, in one short sentence.");
  const [where, from, title] = [
    words(given.where, 40),
    words(given.from, 60),
    words(given.title, 60),
  ];
  const tell = (Array.isArray(given.tell) ? given.tell : [])
    .map((fact) => words(fact, 120))
    .filter(Boolean)
    .slice(0, TELL_MOST);
  return {
    who,
    number: words(given.number, 40),
    lang: spoken,
    want,
    first,
    tell,
    ...(where ? { where } : {}),
    ...(from ? { from } : {}),
    ...(booking ? { booking } : {}),
    ...(title ? { title } : {}),
  };
}
