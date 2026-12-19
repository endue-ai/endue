/**
 * The values of a skill that change each time (ADR 0833). From one demonstration she can only
 * guess which: a value that looks like a date, a week, an amount or a number, or that goes into a
 * field named for one ("Week", "합계"), becomes a blank; any other value stays as it was typed.
 * The card after "done" lets the person turn a value into a blank or back, and name it. When the
 * skill runs, a date and a week fill themselves from today in the shape of the value shown (2026-12-19
 * stays a date of that shape, W51 the week's number after a W), and the rest are asked. Pure.
 */
import type { ActStep, Blank, BlankKind, Step } from "./protocols";

/** A field named for a week, a date or an amount, in the desk's six languages. */
const WEEK_FIELD = /week|주차|^주$|週|周|semaine|woche|\bkw\b/iu;
const DATE_FIELD = /date|day|날짜|일자|日付|日期|jour|datum/iu;
const AMOUNT_FIELD =
  /total|amount|sum|price|금액|합계|총액|金額|合計|金额|总计|montant|prix|betrag|summe/iu;

const ISO_DATE = /^(\d{4})([-./])(\d{1,2})\2(\d{1,2})$/u;
const DAY_FIRST = /^(\d{1,2})([-./])(\d{1,2})\2(\d{2}|\d{4})$/u;
const WEEK = /^(\d{4}-)?(w|kw|week\s?)?(\d{1,2})(주차?|週|周)?$/iu;
const AMOUNT = /^(?:[$€£¥₩]\s?[\d.,\s]*\d|[\d.,\s]*\d\s?(?:원|円|元|€|eur|usd|krw))$/iu;
const NUMBER = /^[-+]?\d[\d.,\s]*$/u;

/** The kind of blank `value` in the field `title` would be, or undefined when it stays as typed. */
export function blankKindOf(value: string, title = ""): BlankKind | undefined {
  const v = value.trim();
  if (!v) return undefined;
  if (ISO_DATE.test(v) || DAY_FIRST.test(v)) return "date";
  if (WEEK.test(v) && (/[a-z주週周]/iu.test(v) || WEEK_FIELD.test(title))) return "week";
  if (AMOUNT.test(v)) return "amount";
  if (NUMBER.test(v)) return AMOUNT_FIELD.test(title) ? "amount" : "number";
  if (DATE_FIELD.test(title) && /\d/u.test(v)) return "date";
  return undefined;
}

/** A blank's name from its field's title, else its kind, made unique among `taken`. */
function nameOf(step: ActStep, kind: BlankKind, taken: ReadonlySet<string>): string {
  const base = (step.title ?? kind).trim().slice(0, 32) || kind;
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
}

/**
 * The steps with a blank named on each value that looks like it changes each time, and the
 * blanks: the guess the card shows first.
 */
export function guessBlanks(steps: readonly Step[]): { steps: Step[]; blanks: Blank[] } {
  const blanks: Blank[] = [];
  const taken = new Set<string>();
  const out = steps.map((step): Step => {
    if (step.kind !== "act" || step.act !== "set" || step.value === undefined) return step;
    const kind = blankKindOf(step.value, step.title);
    if (!kind) return step;
    const name = nameOf(step, kind, taken);
    taken.add(name);
    blanks.push({ name, kind, example: step.value });
    return { ...step, blank: name };
  });
  return { steps: out, blanks };
}

const two = (n: number) => String(n).padStart(2, "0");

/** The ISO week of `day`, and its year. */
export function isoWeek(day: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()));
  const weekday = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - weekday);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return {
    year: d.getUTCFullYear(),
    week: Math.ceil(((d.getTime() - start) / 86_400_000 + 1) / 7),
  };
}

/** `today` written as `example` writes a date: its order, separator and year length. */
function dateLike(example: string, today: Date): string | undefined {
  const [y, m, d] = [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  const iso = ISO_DATE.exec(example.trim());
  if (iso) {
    const [, , sep, month = ""] = iso;
    const pad = (n: number) => (month.length === 2 ? two(n) : String(n));
    return `${y}${sep}${pad(m)}${sep}${pad(d)}`;
  }
  const first = DAY_FIRST.exec(example.trim());
  if (!first) return undefined;
  const [, a = "", sep, , year = ""] = first;
  const pad = (n: number) => (a.length === 2 ? two(n) : String(n));
  const yy = year.length === 2 ? two(y % 100) : String(y);
  // 12/19 with a first part over 12 reads day first; otherwise month first, as most such dates.
  const dayFirst = Number(a) > 12;
  return dayFirst ? `${pad(d)}${sep}${pad(m)}${sep}${yy}` : `${pad(m)}${sep}${pad(d)}${sep}${yy}`;
}

/** This week's number written as `example` writes a week (2026-W51, W51, 51주, 51). */
function weekLike(example: string, today: Date): string | undefined {
  const found = WEEK.exec(example.trim());
  if (!found) return undefined;
  const [, year, prefix = "", number = "", suffix = ""] = found;
  const { year: y, week } = isoWeek(today);
  const n = number.length === 2 ? two(week) : String(week);
  return `${year ? `${y}-` : ""}${prefix}${n}${suffix}`;
}

/** What a blank holds today without asking, if it fills itself. */
export function filledToday(blank: Blank, today: Date): string | undefined {
  if (blank.kind === "date") return dateLike(blank.example, today);
  if (blank.kind === "week") return weekLike(blank.example, today);
  return undefined;
}

/** The blanks that must be asked: those that do not fill themselves today. */
export const asked = (blanks: readonly Blank[], today: Date): Blank[] =>
  blanks.filter((b) => filledToday(b, today) === undefined);

/**
 * The steps with every blank's value put in: `values` first (what the person said), else what
 * fills itself today. Undefined, naming the blank, when one has no value.
 */
export function filled(
  steps: readonly Step[],
  blanks: readonly Blank[],
  values: Readonly<Record<string, string>>,
  today: Date,
): { steps: Step[] } | { missing: string } {
  const out: Step[] = [];
  for (const step of steps) {
    if (step.kind !== "act" || !step.blank) {
      out.push(step);
      continue;
    }
    const blank = blanks.find((b) => b.name === step.blank);
    const value = values[step.blank] ?? (blank ? filledToday(blank, today) : undefined);
    if (value === undefined) return { missing: step.blank };
    const { blank: _, ...rest } = step;
    out.push({ ...rest, value });
  }
  return { steps: out };
}
