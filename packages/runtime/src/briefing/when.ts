/**
 * When the briefing is due (ADR 0626): the morning one from its time until the evening one's (18:00
 * when the evening one is off, midnight when that comes before the morning's), the evening one from
 * its time until midnight; each once a day. Pure, so the windows are read in one place; `mount.ts` adds the moment.
 */
import { dayOf } from "../eris/manner";
import type { BriefingKind } from "./types";

const HOUR = 3600_000;
const DAY_MINUTES = 24 * 60;
/** Where the morning's window ends while the evening one is off. */
const EVENING = 18 * 60;
/** How far back the night's runs reach without a wrap-up in the last day. */
export const NIGHT_MS = 18 * HOUR;

/** The minutes after midnight each kind is due from; a kind switched off is absent. */
export type Times = Partial<Record<BriefingKind, number>>;

/** What was given: the day of each kind, and when the last wrap-up was. */
export interface Given {
  morning?: string;
  evening?: string;
  eveningAt?: number;
}

const minutesAt = (ms: number) => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
};

/** The kind due at `now`, if any: the evening one first, since it ends the morning's window. */
export function dueKind(times: Times, given: Given, now: number): BriefingKind | undefined {
  const minutes = minutesAt(now);
  const today = dayOf(now);
  const { morning, evening } = times;
  if (evening !== undefined && minutes >= evening && given.evening !== today) return "evening";
  if (morning === undefined || minutes < morning || given.morning === today) return undefined;
  const until = evening ?? EVENING;
  const end = until > morning ? until : DAY_MINUTES;
  return minutes < end ? "morning" : undefined;
}

/** Where the briefing's "since" starts: the last wrap-up within a day, else 18 hours back. */
export function sinceOf(given: Given, now: number): number {
  const last = given.eveningAt;
  return last !== undefined && last < now && now - last <= 24 * HOUR ? last : now - NIGHT_MS;
}

/** Local midnight of the day `ms` is in, `days` days on. */
export function midnight(ms: number, days = 0): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}

/** `minutes` after the local midnight of the day `ms` is in, `days` days on. */
export const timeOn = (ms: number, minutes: number, days = 0): number => {
  const d = new Date(midnight(ms, days));
  d.setMinutes(minutes);
  return d.getTime();
};
