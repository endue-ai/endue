/**
 * When two people could meet (ADR 0963), from the busy times of one calendar. The asking Eris offers
 * the stretches her person is free for it on the days they named (`freeIn`), a friend's Eris picks
 * the times out of those that suit her own person (`suits`), and nothing but these times is ever
 * told. A thing to do has its hours: a dinner is looked for in the evening, at seven when it can
 * be. Days and hours are the ones of this computer's clock; pure.
 */
import type { FriendMeetWhat, FriendSpan } from "@endue-ai/bridge";

const MINUTE = 60_000;
/** A start is on the half hour, unless the free time itself begins between two. */
const STEP = 30;
/** The most days one question looks at, and the most stretches it tells (`FriendMeetFree.free`). */
export const DAYS_MOST = 14;
const SPANS_MOST = 31;
/** Nobody is asked to be there sooner than this. */
const SOONEST = 30 * MINUTE;

/** A stretch of time, in milliseconds. */
export interface Span {
  start: number;
  end: number;
}

/** Minutes after midnight; `to` may be past it (1500 is one in the morning). */
export interface Hours {
  from: number;
  to: number;
}

/** When a thing is done, its usual start and how long it takes, in minutes. */
export interface Usual extends Hours {
  at: number;
  minutes: number;
}

const clock = (hour: number, minute = 0) => hour * 60 + minute;

export const USUAL: Record<FriendMeetWhat, Usual> = {
  breakfast: { from: clock(7), to: clock(10), at: clock(8), minutes: 60 },
  lunch: { from: clock(11, 30), to: clock(14), at: clock(12), minutes: 60 },
  coffee: { from: clock(13), to: clock(18), at: clock(15), minutes: 60 },
  dinner: { from: clock(18, 30), to: clock(21), at: clock(19), minutes: 120 },
  drinks: { from: clock(19), to: clock(23), at: clock(20), minutes: 120 },
  call: { from: clock(9), to: clock(21), at: clock(20), minutes: 30 },
  meeting: { from: clock(9), to: clock(18), at: clock(14), minutes: 60 },
  other: { from: clock(10), to: clock(21), at: clock(14), minutes: 60 },
};

/** The day `text` ("2026-12-30") names, at midnight here; undefined when it is none. */
export function dayOf(text: string): number | undefined {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(text.trim());
  if (!parts) return undefined;
  const [year, month, day] = parts.slice(1).map(Number) as [number, number, number];
  const at = new Date(year, month - 1, day);
  return at.getMonth() === month - 1 && at.getDate() === day ? at.getTime() : undefined;
}

/** `minutes` after the midnight `day`, on the clock: a day may have 23 or 25 hours. */
export function at(day: number, minutes: number): number {
  const date = new Date(day);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minutes).getTime();
}

const midnight = (ms: number) => at(ms, 0);
const nextDay = (day: number) => {
  const date = new Date(day);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
};

/** The parts of `span` that no `busy` time covers and that hold `minutes`, in order. */
export function without(span: Span, busy: readonly Span[], minutes: number): Span[] {
  const least = minutes * MINUTE;
  const parts: Span[] = [];
  let { start } = span;
  const inside = busy
    .filter((b) => b.end > span.start && b.start < span.end && b.end > b.start)
    .sort((a, b) => a.start - b.start);
  for (const taken of inside) {
    if (taken.start - start >= least) parts.push({ start, end: taken.start });
    start = Math.max(start, taken.end);
  }
  if (span.end - start >= least) parts.push({ start, end: span.end });
  return parts;
}

/** Every day from the midnight `from` to the midnight `to`, `DAYS_MOST` at most. */
export function daysFrom(from: number, to: number): number[] {
  const days: number[] = [];
  for (let day = midnight(from); day <= to && days.length < DAYS_MOST; day = nextDay(day))
    days.push(day);
  return days;
}

/** When the person is free for it on `days`, for `minutes`, within `hours` of each. */
export function freeIn(
  days: readonly number[],
  { hours, minutes }: { hours: Hours; minutes: number },
  busy: readonly Span[],
  now: number,
): Span[] {
  return days
    .flatMap((day) => {
      const span = {
        start: Math.max(at(day, hours.from), now + SOONEST),
        end: at(day, hours.to),
      };
      return span.end > span.start ? without(span, busy, minutes) : [];
    })
    .slice(0, SPANS_MOST);
}

/** The start in `free` nearest to the usual one of its day that leaves `minutes`. */
function startIn(free: Span, usual: number, minutes: number): number {
  const day = midnight(free.start);
  const last = free.end - minutes * MINUTE;
  const wanted = at(day, usual);
  if (wanted >= free.start && wanted <= last) return wanted;
  if (wanted > last) {
    // The last half hour that still fits.
    const steps = Math.floor((last - day) / MINUTE / STEP) * STEP;
    return Math.max(free.start, Math.min(last, at(day, steps)));
  }
  const steps = Math.ceil((free.start - day) / MINUTE / STEP) * STEP;
  const next = at(day, steps);
  return next <= last ? next : free.start;
}

/**
 * The times out of `offered` that suit a person with `busy`, one a day: those near the usual hour
 * first, each kind in order. Empty when none does.
 */
export function suits(
  offered: readonly Span[],
  { what, minutes }: { what: FriendMeetWhat; minutes: number },
  busy: readonly Span[],
  now: number,
): Span[] {
  const usual = USUAL[what].at;
  const off = (span: Span) => Math.abs(span.start - at(midnight(span.start), usual));
  const best = new Map<number, Span>();
  for (const span of offered) {
    const from = { start: Math.max(span.start, now + SOONEST), end: span.end };
    for (const free of without(from, busy, minutes)) {
      const start = startIn(free, usual, minutes);
      const time = { start, end: start + minutes * MINUTE };
      const day = midnight(start);
      const other = best.get(day);
      if (!other || off(time) < off(other)) best.set(day, time);
    }
  }
  const far = (span: Span) => (off(span) >= 60 * MINUTE ? 1 : 0);
  return [...best.values()].sort((a, b) => far(a) - far(b) || a.start - b.start);
}

/** Whether `time` lies in one of `free`: what a friend picks is only ever out of what was offered. */
export const within = (time: Span, free: readonly Span[]): boolean =>
  free.some((f) => f.start <= time.start && time.end <= f.end && time.end > time.start);

const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
/** Moments go over the wire in UTC: two friends may live in two zones. */
export const wired = ({ start, end }: Span): FriendSpan => ({ start: iso(start), end: iso(end) });
export const unwired = ({ start, end }: FriendSpan): Span => ({
  start: Date.parse(start),
  end: Date.parse(end),
});
