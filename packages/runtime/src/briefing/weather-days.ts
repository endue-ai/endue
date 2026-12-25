/**
 * The days the weather is told for (ADR 1002): the rest of today, a later day, the weekend or the next
 * seven days, each as the clock of the place has it. Pure.
 */

/** In the order a week's days are counted in. */
export const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

/** What the weather is asked for by. A weekday is the next such day, and today counts. */
export const DAYS = [
  "today",
  "tomorrow",
  "after-tomorrow",
  "week",
  "weekend",
  ...WEEKDAYS,
] as const;
export type Day = (typeof DAYS)[number];

/** One day of a place, `ahead` days from today; of today, what is left of it. */
export interface Span {
  ahead: number;
  from: number;
  to: number;
}

/** What the clock of `zone` says at `ms`, read as if it were UTC's; without one, the computer's. */
function clockAt(ms: number, zone?: string): number {
  const read = new Intl.DateTimeFormat("en-US", {
    ...(zone ? { timeZone: zone } : {}),
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(ms);
  const of = (type: Intl.DateTimeFormatPartTypes) =>
    Number(read.find((part) => part.type === type)?.value);
  const time = Date.UTC(of("year"), of("month") - 1, of("day"), of("hour"), of("minute"));
  return time + of("second") * 1000;
}

/** The midnight that begins the day `ahead` days after the one `now` is in there. */
export function dayStart(now: number, ahead: number, zone?: string): number {
  const today = new Date(clockAt(now, zone));
  const clock = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + ahead);
  // The clocks may change on the way there: the second look is at that night's own.
  const atThatClock = (ms: number) => clock - (clockAt(ms, zone) - ms);
  const first = atThatClock(clock);
  const second = atThatClock(first);
  // Where they go forward at midnight itself (Havana, Santiago), the day begins an hour on.
  return clockAt(second, zone) === clock ? second : Math.max(first, second);
}

/** The date of the day that `ms` is in there: 2026-12-26. */
export const dateAt = (ms: number, zone?: string): string =>
  new Date(clockAt(ms, zone)).toISOString().slice(0, 10);

/** How many days ahead each day of `day` is, `today` being a weekday counted from Sunday. */
function aheadOf(day: Day, today: number): number[] {
  switch (day) {
    case "today":
      return [0];
    case "tomorrow":
      return [1];
    case "after-tomorrow":
      return [2];
    case "week":
      return [0, 1, 2, 3, 4, 5, 6];
    case "weekend":
      // Its Sunday is what is left of it by then.
      return today === 0 ? [0] : [6 - today, 7 - today];
    default:
      return [(WEEKDAYS.indexOf(day) - today + 7) % 7];
  }
}

/** The days that `day` is, by the clock of `zone`. */
export function spansOf(day: Day, now: number, zone?: string): Span[] {
  const today = new Date(clockAt(now, zone)).getUTCDay();
  return aheadOf(day, today).map((ahead) => ({
    ahead,
    from: ahead === 0 ? now : dayStart(now, ahead, zone),
    to: dayStart(now, ahead + 1, zone),
  }));
}

/** A time zone for a place that names none: by the sun, which is an hour or two off at most. */
export function zoneBySun(lon: number): string {
  const hours = Math.round(lon / 15);
  // `Etc/GMT-9` is nine hours ahead.
  return hours === 0 ? "Etc/GMT" : `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`;
}
