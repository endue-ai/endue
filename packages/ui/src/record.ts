/**
 * What a record says of who and when (ADR 0957): the letters in a person's mark (`.desk-avatar` in
 * record.css), and the time at the end of a row (`.desk-timeline-time`).
 */

/** A Korean name as it is written: the family name and the given name in one word. */
const KOREAN = /^\p{Script=Hangul}{3,4}$/u;

/**
 * The letters of a person's avatar, `most` of them: the first of the first and of the last word, or of
 * what stands before the `@` of an address. A Korean name of three syllables is told by the last two,
 * the given name: half of the people there share five family names.
 */
export function initials(name: string, most: 1 | 2 = 2): string {
  const words = name
    .trim()
    .replace(/(?<=.)@.*$/u, "")
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
  const [first = "", last = ""] = [words[0], words.length > 1 ? words.at(-1) : ""];
  const letters =
    !last && KOREAN.test(first) ? [...first].slice(-2) : [[...first][0], [...last][0]];
  return letters.filter(Boolean).slice(0, most).join("").toUpperCase() || "?";
}

const HOURS: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const DAY: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

/**
 * When something was, as a list of what happened says it: "09:40" today, "Nov 20, 17:30" on another
 * day, with its year when that is another. A time that cannot be read says nothing.
 */
export function timeOf(at: number | string, now: number, language: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return "";
  const today = new Date(now);
  const same = time.toDateString() === today.toDateString();
  const year = time.getFullYear() === today.getFullYear() ? {} : { year: "numeric" as const };
  return new Intl.DateTimeFormat(language, {
    ...(same ? {} : { ...year, ...DAY }),
    ...HOURS,
  }).format(time);
}
