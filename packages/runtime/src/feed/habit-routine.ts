/**
 * A habit in words and as a routine (ADR 0628): when it happens, in the person's language; the
 * routine a yes makes (ADR 0500), its line naming each step with its id and `allow` holding the
 * steps; and whether a routine the person has already does it. Pure.
 */
import type { Language, Routine, RoutineDay } from "@endue-ai/bridge";
import { feedText } from "./copy";
import type { Habit } from "./habit";

/** A routine at a time within this many minutes of the habit's does it already. */
const NEAR = 30;
const WEEKDAYS = "mon,tue,wed,thu,fri";
const WEEKEND = "sat,sun";
/** A Sunday, then the week's days after it, for their names. */
const SUNDAY = new Date(2026, 11, 13);
const WEEK: RoutineDay[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

const timeOf = (lang: Language, hhmm: string): string => {
  const d = new Date(SUNDAY);
  d.setHours(0, minutesOf(hhmm), 0, 0);
  return new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" }).format(d);
};

const dayName = (lang: Language, day: RoutineDay): string => {
  const d = new Date(SUNDAY);
  d.setDate(d.getDate() + WEEK.indexOf(day));
  return new Intl.DateTimeFormat(lang, { weekday: "long" }).format(d);
};

/** Names as one phrase: "A, B and C". */
export const listOf = (lang: Language, names: readonly string[]): string =>
  new Intl.ListFormat(lang, { type: "conjunction" }).format(names);

/** When the habit happens: "평일 오전 9:00", "every weekday around 9:00 AM". */
export function whenText(lang: Language, habit: Habit): string {
  const time = timeOf(lang, habit.at);
  const days = habit.days.join(",");
  if (days === WEEKDAYS) return feedText(lang, "habits.when.weekdays", { time });
  if (days === WEEKEND) return feedText(lang, "habits.when.weekend", { time });
  const [day] = habit.days;
  if (habit.days.length === 1 && day)
    return feedText(lang, "habits.when.day", { time, day: dayName(lang, day) });
  return feedText(lang, "habits.when.daily", { time });
}

/** A short, stable id for the routine of a habit. */
function idOf(key: string): string {
  let hash = 0x811c9dc5;
  for (const char of key) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return `habit-${hash.toString(16).padStart(8, "0")}`;
}

/** The routine a yes makes: at the habit's time and days, in this computer's time zone. */
export function routineOf(lang: Language, habit: Habit, titles: readonly string[]): Routine {
  const named = habit.steps.map((id, i) => `${titles[i] ?? id} (${id})`);
  const name = feedText(lang, "habits.name", {
    when: whenText(lang, habit),
    steps: listOf(lang, titles),
  });
  return {
    id: idOf(habit.key),
    name: name.length > 100 ? `${name.slice(0, 99)}…` : name,
    when: {
      at: [habit.at],
      ...(habit.days.length > 0 ? { days: habit.days } : {}),
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    line: feedText(lang, "habits.routine", { steps: listOf(lang, named) }),
    allow: [...habit.steps],
    output: "notice",
    missed: "skip",
    enabled: true,
  };
}

const allows = (allow: readonly string[], id: string): boolean =>
  allow.some((a) => a === id || (a.endsWith(".*") && id.startsWith(a.slice(0, -1))));

/** Whether `routine` already does the habit: all its steps, at a time near the habit's. */
export function coveredBy(routine: Routine, habit: Habit): boolean {
  if (!habit.steps.every((id) => allows(routine.allow, id))) return false;
  const at = minutesOf(habit.at);
  return (routine.when.at ?? []).some((t) => {
    const gap = Math.abs(minutesOf(t) - at);
    return Math.min(gap, 1440 - gap) <= NEAR;
  });
}
