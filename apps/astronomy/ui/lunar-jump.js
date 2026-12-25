import { DAY, FIRST, LAST } from "./clock.js";

// ICU's Korean calendar supplies its related Gregorian year and a distinct leap-month part.
// Choose noon in Seoul to avoid historical offset changes at midnight.
const fmt = new Intl.DateTimeFormat("ko-KR-u-nu-latn", {
  calendar: "dangi",
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});
export function seoulLunar(ms) {
  const parts = Object.fromEntries(fmt.formatToParts(ms).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.relatedYear),
    month: Number(parts.month?.match(/\d+/)?.[0]),
    day: Number(parts.day),
    leap: parts.month?.includes("윤"),
  };
}
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
function noon(ms) {
  const [h, m, s] = clock.format(ms).split(":").map(Number);
  return ms + ((12 - h) * 3600 - m * 60 - s) * 1000;
}
export function findLunarDate(year, month, day, leap) {
  if (fmt.resolvedOptions().calendar !== "dangi") return null;
  // A lunar year starts in January or February and may extend into the next Gregorian year.
  const start = Date.UTC(year, 0, 1, 3);
  for (
    let ms = Math.max(start, FIRST + 3 * 3600000);
    ms < Math.min(start + 420 * DAY, LAST + 1);
    ms += DAY
  ) {
    const current = seoulLunar(ms);
    if (
      current.year === year &&
      current.month === month &&
      current.day === day &&
      current.leap === leap
    )
      return noon(ms);
  }
  return null;
}
