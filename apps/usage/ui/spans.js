// The spans the history shows, in the computer's own time: today, the last 7 and the last 30 days,
// each from a local midnight to the next one after now. The core cuts days and hours at the UTC
// offset of `from` (ADR 0535), so the times carry the offset of the computer at that midnight.

/** The spans, by name, and how many days each holds. */
export const SPANS = /** @type {const} */ ({ today: 1, week: 7, month: 30 });

/** @typedef {keyof typeof SPANS} SpanName */
/** @typedef {{ name: SpanName, from: string, to: string, start: number, end: number, days: number }} Span */

const two = (/** @type {number} */ n) => String(Math.trunc(Math.abs(n))).padStart(2, "0");

/** A local time as RFC 3339 with the computer's offset then. @param {Date} at */
export function local(at) {
  const offset = -at.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}:00`;
  return `${day}T${time}${sign}${two(offset / 60)}:${two(offset % 60)}`;
}

/**
 * The span `name` at `now`: from the local midnight its days before the next one, to that next one.
 * @param {SpanName} name
 * @param {number} now
 * @returns {Span}
 */
export function spanOf(name, now) {
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  const start = new Date(end);
  start.setDate(start.getDate() - SPANS[name]);
  return {
    ...{ name, from: local(start), to: local(end) },
    ...{ start: start.getTime(), end: end.getTime(), days: SPANS[name] },
  };
}

/** The local midnights of a span, the first first. @param {Span} span */
export function daysOf(span) {
  const days = [];
  for (let at = new Date(span.start); at.getTime() < span.end; at.setDate(at.getDate() + 1))
    days.push(new Date(at));
  return days;
}
