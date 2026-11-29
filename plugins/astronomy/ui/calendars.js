import { DAY, J2000, jd, wrap } from "./clock.js";

const days = new Map();
export function civilDay(ms, timeZone) {
  if (!days.has(timeZone))
    days.set(
      timeZone,
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        calendar: "gregory",
        year: "numeric",
        month: "numeric",
        day: "numeric",
      }),
    );
  const parts = Object.fromEntries(
    days
      .get(timeZone)
      .formatToParts(ms)
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
}

const pad = (n) => String(n).padStart(2, "0");
export function historicalDates(day) {
  const date = new Date(day);
  const weekday = date.getUTCDay() || 7;
  const thursday = new Date(day + (4 - weekday) * DAY);
  const year = thursday.getUTCFullYear();
  const week = 1 + Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * DAY));
  const jdn = Math.floor(jd(day) + 0.5);
  // Julian calendar from the integral Julian day number.
  const c = jdn + 32082,
    d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4),
    m = Math.floor((5 * e + 2) / 153);
  const month = m + 3 - 12 * Math.floor(m / 10);
  const julian = [
    d - 4800 + Math.floor(m / 10),
    pad(month),
    pad(e - Math.floor((153 * m + 2) / 5) + 1),
  ].join("-");
  let count = jdn - 584283; // Goodman–Martínez–Thompson correlation.
  const longCount = [144000, 7200, 360, 20, 1]
    .map((unit) => {
      const digit = Math.floor(count / unit);
      count %= unit;
      return digit;
    })
    .join(".");
  return { week: `${year}-W${pad(week)}-${weekday}`, julian, longCount };
}
export function sidereal(ms) {
  const d = jd(ms) - J2000,
    t = d / 36525;
  const hours = wrap(18.697374558 + 24.06570982441908 * d + 0.000025862 * t * t, 24);
  const seconds = Math.floor(hours * 3600);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(pad)
    .join(":");
}

// Discover ICU data at runtime. A formatter can otherwise silently fall back to Gregorian.
export function calendarFormats(locale, timeZone) {
  const requested = new Set(["gregory", "dangi", "chinese", ...Intl.supportedValuesOf("calendar")]);
  const labels = new Intl.DisplayNames(locale, { type: "calendar" });
  return [...requested].flatMap((id) => {
    const format = new Intl.DateTimeFormat(locale, {
      calendar: id,
      timeZone,
      year: "numeric",
      month: "long",
      day: "numeric",
      era: "short",
    });
    return format.resolvedOptions().calendar === id ? [{ id, label: labels.of(id), format }] : [];
  });
}
