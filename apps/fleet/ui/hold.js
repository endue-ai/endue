// The quiet hours (ADR 0543): from a start to an end in the desk's time zone, across midnight when
// the end comes first. Inside them Fleet holds its notices until the end.

/** @typedef {import("./choices.js").Hours} Hours */

/** Minutes after the local midnight at `now`. @param {number} now */
const minuteOfDay = (now) => {
  const at = new Date(now);
  return at.getHours() * 60 + at.getMinutes();
};

/**
 * Whether `now` is inside the hours.
 * @param {Hours} hours
 * @param {number} now
 */
export function quietAt({ start, end }, now) {
  const minute = minuteOfDay(now);
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

/**
 * When the hours that hold `now` end: the next local time at their end.
 * @param {Hours} hours
 * @param {number} now
 */
export function quietEnds({ end }, now) {
  const at = new Date(now);
  at.setHours(Math.floor(end / 60), end % 60, 0, 0);
  if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}
