/** How she says a booking and its parts, on the phone and to the person (ADR 0966). */
import type { Language } from "@endue-ai/bridge";
import { clockText } from "../friends/words";
import { chosen, together } from "../i18n/particles";
import { callsText } from "./copy";
import { type Booking, type Errand, startOf } from "./errand";

const DAY = 86_400_000;

/** Korean says half past as "반" on the phone. */
const spoken = (clock: string) => clock.replace(/(시) 30분/u, "$1 반");

/** "토요일 저녁 7시 반"; a day past a week from now with its date as well. */
export function whenSaid(
  lang: Language,
  booking: Pick<Booking, "date" | "time">,
  now: number,
): string {
  const at = startOf(booking);
  const near = at - new Date(now).setHours(0, 0, 0, 0) < 7 * DAY;
  const date = near ? {} : ({ month: "long", day: "numeric" } as const);
  const day = new Intl.DateTimeFormat(lang, { weekday: "long", ...date }).format(at);
  return `${day} ${spoken(clockText(lang, at, true))}`;
}

export const peopleSaid = (lang: Language, count: number): string =>
  callsText(lang, "people", { count });

/** All of a booking in one phrase, for reading it back: "토요일 저녁 7시 반, 4명, 이하늘 이름으로". */
export function bookingSaid(lang: Language, booking: Booking, now: number): string {
  const { people, name } = booking;
  return [
    whenSaid(lang, booking, now),
    ...(people ? [peopleSaid(lang, people)] : []),
    ...(name ? [callsText(lang, "nameSaid", { name })] : []),
  ].join(", ");
}

/** What came of it, in the line her island ends with. */
export function bookedLine(lang: Language, booking: Booking, now: number): string {
  const when = whenSaid(lang, booking, now);
  return booking.note
    ? callsText(lang, "bookedNote", { when, note: chosen(lang, booking.note) })
    : callsText(lang, "booked", { when: chosen(lang, when) });
}

/** "1분 4초", "42초". */
export function lengthSaid(lang: Language, ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  const unit = (value: number, name: "minute" | "second") =>
    new Intl.NumberFormat(lang, { style: "unit", unit: name, unitDisplay: "short" }).format(value);
  const [whole, rest] = [Math.floor(seconds / 60), seconds % 60];
  return [
    ...(whole ? [unit(whole, "minute")] : []),
    ...(rest || !whole ? [unit(rest, "second")] : []),
  ].join(" ");
}

/** A call's clock: "0:07", "12:30". */
export function clockSaid(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "소담(을지로)": whom she calls, and where. */
export const placeSaid = (lang: Language, { who, where }: Pick<Errand, "who" | "where">): string =>
  where ? callsText(lang, "place", { who, where }) : who;

/** What stands in a sentence about them: the name, and with the particle that goes with it. */
export const whoParams = (lang: Language, who: string) => ({ who, with: together(lang, who) });
