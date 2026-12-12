/**
 * Repeated work at similar times (ADR 0628): runs at most ten minutes apart on one day are one
 * sitting; the same two to five steps in a sitting that starts within the same hour on at least
 * three days of the last three weeks are a habit. Its time is the middle start, to five minutes;
 * its days are that weekday when all fall on one, weekdays when all fall Monday to Friday,
 * weekends when all fall on Saturday or Sunday, else every day. Pure: it reads command ids and
 * times, nothing else.
 */
import type { RoutineDay } from "@endue-ai/bridge";
import { dayOf } from "../eris/manner";

/** One run of a command that counts: which, and when (wall-clock ms). */
export interface Run {
  id: string;
  at: number;
}

export interface Habit {
  /** The same steps on the same kind of days keep one key, whatever their order or minute. */
  key: string;
  /** In the order of the latest sitting. */
  steps: string[];
  /** HH:MM. */
  at: string;
  /** The days it runs on; empty is every day. */
  days: RoutineDay[];
  /** On how many days it was seen. */
  seen: number;
  /** When the latest sitting ended. */
  last: number;
}

const MINUTE = 60_000;
/** Runs further apart than this are two sittings. */
const GAP_MS = 10 * MINUTE;
/** The starts of one habit fall within this many minutes. */
const SPAN = 60;
/** How far back it looks. */
export const WINDOW_MS = 21 * 1440 * MINUTE;
export const MIN_DAYS = 3;
export const MIN_STEPS = 2;
export const MAX_STEPS = 5;
const WEEK: RoutineDay[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAYS: RoutineDay[] = ["mon", "tue", "wed", "thu", "fri"];
const WEEKEND: RoutineDay[] = ["sat", "sun"];

interface Sitting {
  day: string;
  weekday: RoutineDay;
  /** Minutes after midnight. */
  start: number;
  end: number;
  steps: string[];
}

const minutesOf = (ms: number) => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
};

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The runs as sittings, oldest first. */
export function sittingsOf(runs: readonly Run[]): Sitting[] {
  const out: Sitting[] = [];
  let last: { at: number; sitting: Sitting } | undefined;
  for (const run of [...runs].sort((a, b) => a.at - b.at)) {
    const day = dayOf(run.at);
    if (last && last.sitting.day === day && run.at - last.at <= GAP_MS) {
      if (!last.sitting.steps.includes(run.id)) last.sitting.steps.push(run.id);
      last.sitting.end = run.at;
    } else {
      const sitting: Sitting = {
        day,
        weekday: WEEK[new Date(run.at).getDay()] ?? "mon",
        start: minutesOf(run.at),
        end: run.at,
        steps: [run.id],
      };
      out.push(sitting);
    }
    last = { at: run.at, sitting: out[out.length - 1] as Sitting };
  }
  return out;
}

const daysOf = (sittings: readonly Sitting[]): RoutineDay[] => {
  const weekdays = new Set(sittings.map((s) => s.weekday));
  const [only] = weekdays;
  if (weekdays.size === 1 && only) return [only];
  if ([...weekdays].every((d) => WEEKDAYS.includes(d))) return WEEKDAYS;
  if ([...weekdays].every((d) => WEEKEND.includes(d))) return WEEKEND;
  return [];
};

/** The sittings holding every step, one a day, whose starts fall within one hour, most days. */
function bestWindow(sittings: readonly Sitting[], steps: readonly string[]): Sitting[] {
  const holding = sittings.filter((s) => steps.every((id) => s.steps.includes(id)));
  let best: Sitting[] = [];
  for (const from of holding) {
    const byDay = new Map<string, Sitting>();
    for (const s of holding)
      if (s.start >= from.start && s.start <= from.start + SPAN && !byDay.has(s.day))
        byDay.set(s.day, s);
    if (byDay.size > best.length) best = [...byDay.values()];
  }
  return best;
}

/** The habits in `runs` at `now`, the most often seen first. */
export function findHabits(runs: readonly Run[], now: number): Habit[] {
  const sittings = sittingsOf(runs.filter((r) => r.at <= now && now - r.at <= WINDOW_MS));
  // Candidates: the steps two sittings of different days, an hour apart at most, share.
  const candidates = new Map<string, string[]>();
  sittings.forEach((a, i) => {
    for (const b of sittings.slice(i + 1)) {
      if (a.day === b.day || Math.abs(a.start - b.start) > SPAN) continue;
      const shared = a.steps.filter((id) => b.steps.includes(id));
      if (shared.length < MIN_STEPS || shared.length > MAX_STEPS) continue;
      candidates.set([...shared].sort().join(","), shared);
    }
  });
  const found: Habit[] = [];
  for (const [ids, steps] of candidates) {
    const seen = bestWindow(sittings, steps);
    if (seen.length < MIN_DAYS) continue;
    const starts = seen.map((s) => s.start).sort((a, b) => a - b);
    const middle = starts[Math.floor((starts.length - 1) / 2)] ?? 0;
    const latest = seen[seen.length - 1] as Sitting;
    const days = daysOf(seen);
    found.push({
      key: `habit:${ids}:${days.join("-") || "every"}`,
      steps: latest.steps.filter((id) => steps.includes(id)),
      at: hhmm(Math.round(middle / 5) * 5),
      days,
      seen: seen.length,
      last: latest.end,
    });
  }
  // A habit inside a bigger one seen as often is the bigger one.
  const kept = found.filter(
    (h) =>
      !found.some(
        (o) =>
          o !== h &&
          o.steps.length > h.steps.length &&
          o.seen >= h.seen &&
          h.steps.every((id) => o.steps.includes(id)),
      ),
  );
  return kept.sort((a, b) => b.seen - a.seen || b.steps.length - a.steps.length);
}
