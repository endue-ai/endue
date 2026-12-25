// A universal view's templates (UniversalTemplate): `{path}` is a field of the entry, `{{` and `}}`
// are braces, `{path|time}`, `|date`, `|relative`, `|number` and `|since` format it, and `{a@b}`
// reads field b of the view's entries whose ids field a holds. A text with `relative` or `since`
// changes with the clock alone: the fill says when it next will, so a page redraws it then and not
// on every frame.

import { valueAt } from "./rows";
import { dayLabel, dayOf, timeText, type UniversalEnv, whenOf } from "./time";

/** A filled template, and the time its text changes next by the clock alone. */
export interface Filled {
  text: string;
  changesAt?: number;
}

/** Field `field` of the entries whose ids `ids` holds, joined by commas. */
export type Lookup = (ids: unknown, field: string) => string;

const PLACEHOLDER =
  /\{\{|\}\}|\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)(?:@([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*))?(?:\|(time|date|relative|number|since))?\}/g;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const STEPS = [
  { unit: "day", ms: DAY },
  { unit: "hour", ms: HOUR },
  { unit: "minute", ms: MINUTE },
] as const;

const relatives = new Map<string, Intl.RelativeTimeFormat>();
const units = new Map<string, Intl.NumberFormat>();

function relativeFormat(locale: string | undefined): Intl.RelativeTimeFormat {
  const key = locale ?? "";
  let found = relatives.get(key);
  if (!found) {
    found = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    relatives.set(key, found);
  }
  return found;
}

function unitFormat(locale: string | undefined, unit: string): Intl.NumberFormat {
  const key = `${locale ?? ""} ${unit}`;
  let found = units.get(key);
  if (!found) {
    found = new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" });
    units.set(key, found);
  }
  return found;
}

/** The largest unit `ms` holds a whole one of, a minute at least, and how many. */
function span(ms: number): { unit: "day" | "hour" | "minute"; count: number; size: number } {
  const step = STEPS.find((each) => ms >= each.ms) ?? STEPS[2];
  return { unit: step.unit, count: Math.floor(ms / step.ms), size: step.ms };
}

/** "5 minutes ago", "in 2 hours", "now" under a minute; and when that text next changes. */
export function relativeText(at: number, env: UniversalEnv): Filled {
  const gone = env.now - at;
  const ms = Math.abs(gone);
  const format = relativeFormat(env.locale);
  if (ms < MINUTE) {
    const text = format.format(0, "second");
    return { text, changesAt: gone >= 0 ? at + MINUTE : at };
  }
  const { unit, count, size } = span(ms);
  const text = format.format(gone >= 0 ? -count : count, unit);
  // Past: the next whole unit; ahead: the moment the count drops by one.
  return { text, changesAt: gone >= 0 ? at + (count + 1) * size : at - count * size + 1 };
}

/** "12 minutes", "3 hours": the time passed since `at`, a minute at least; and when it changes. */
export function sinceText(at: number, env: UniversalEnv): Filled {
  const ms = Math.max(0, env.now - at);
  const { unit, count, size } = span(ms);
  const text = unitFormat(env.locale, unit).format(Math.max(1, count));
  return { text, changesAt: at + Math.max(1, count + 1) * size };
}

function plain(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.map(plain).filter(Boolean).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function formatted(value: unknown, format: string, env: UniversalEnv): Filled {
  if (format === "number") {
    const n = typeof value === "number" ? value : Number(value);
    return {
      text: Number.isFinite(n) ? new Intl.NumberFormat(env.locale).format(n) : plain(value),
    };
  }
  const when = whenOf(value, env.zone);
  if (!when) return { text: plain(value) };
  switch (format) {
    case "time":
      return { text: when.day ? "" : timeText(when.at, env) };
    case "date":
      return { text: dayLabel(when.day ?? dayOf(when.at, env.zone), env) };
    case "relative":
      return relativeText(when.at, env);
    default:
      return sinceText(when.at, env);
  }
}

/** Fill `template` over `scope`; the earliest time any of its parts changes by the clock alone. */
export function fillTemplate(
  template: string,
  scope: Record<string, unknown>,
  env: UniversalEnv,
  lookup?: Lookup,
): Filled {
  let changesAt: number | undefined;
  const text = template.replace(
    PLACEHOLDER,
    (match, path?: string, other?: string, format?: string) => {
      if (!path) return match === "{{" ? "{" : "}";
      const value = valueAt(scope, path);
      if (other) return lookup ? lookup(value, other) : "";
      if (!format) return plain(value);
      const filled = formatted(value, format, env);
      if (filled.changesAt !== undefined)
        changesAt = Math.min(changesAt ?? Number.POSITIVE_INFINITY, filled.changesAt);
      return filled.text;
    },
  );
  return changesAt === undefined ? { text } : { text, changesAt };
}

/** Whether a template filled to nothing but its fixed words: every placeholder was empty. */
export function filledNothing(template: string, scope: Record<string, unknown>): boolean {
  const paths = [...template.matchAll(PLACEHOLDER)].flatMap((m) => (m[1] ? [m[1]] : []));
  return paths.length > 0 && paths.every((path) => plain(valueAt(scope, path)) === "");
}
