// The choices the editor offers: repeat presets made from the start date (every week on its weekday,
// every month on its day or on its n-th weekday) and reminder times. A rule that is none of them is
// "custom" and kept as written, so the editor never rewrites a rule it did not make.
import { wallText } from "./format.js";
import { WEEKDAYS } from "./ical/rrule.js";
import { DAY, daysInMonth, weekday, ymd } from "./ical/values.js";

const ORDINALS = ["First", "Second", "Third", "Fourth", "Last"];

/**
 * The repeat presets for an event that starts at `start` (a wall time), worded in `locale`.
 * @param {number} start
 * @param {string} locale
 * @param {import("./words.js").Say} t
 * @returns {Array<{ id: string, label: string, rrule: string | null }>}
 */
export function repeatPresets(start, locale, t) {
  const day = Math.floor(start / DAY);
  const { y, m, d } = ymd(day);
  const wd = weekday(day);
  const last = d + 7 > daysInMonth(y, m);
  const n = last ? -1 : Math.ceil(d / 7);
  const name = (/** @type {Intl.DateTimeFormatOptions} */ options, /** @type {number} */ at) =>
    wallText(locale, at, options);
  const weekdayName = name({ weekday: "long" }, day * DAY);
  return [
    { id: "none", label: t("repeat.none"), rrule: null },
    { id: "daily", label: t("repeat.daily"), rrule: "FREQ=DAILY" },
    {
      id: "weekdays",
      label: t("repeat.weekdays"),
      rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    },
    {
      id: "weekly",
      label: t("repeat.weekly", { weekday: weekdayName }),
      rrule: `FREQ=WEEKLY;BYDAY=${WEEKDAYS[wd]}`,
    },
    {
      id: "monthly-day",
      label: t("repeat.monthlyDay", { day: d }),
      rrule: `FREQ=MONTHLY;BYMONTHDAY=${d}`,
    },
    {
      id: "monthly-weekday",
      label: t(`repeat.monthly${ORDINALS[n < 0 ? 4 : n - 1]}`, { weekday: weekdayName }),
      rrule: `FREQ=MONTHLY;BYDAY=${n}${WEEKDAYS[wd]}`,
    },
    {
      id: "yearly",
      label: t("repeat.yearly", { date: name({ month: "long", day: "numeric" }, day * DAY) }),
      rrule: `FREQ=YEARLY;BYMONTH=${m};BYMONTHDAY=${d}`,
    },
  ];
}

/** Rules that say the same as a preset without naming the day: the day comes from DTSTART. */
const BARE = /** @type {Record<string, string>} */ ({
  "FREQ=DAILY": "daily",
  "FREQ=WEEKLY": "weekly",
  "FREQ=MONTHLY": "monthly-day",
  "FREQ=YEARLY": "yearly",
});

/**
 * The preset a rule is for an event starting at `start`: "none", a preset id, or "custom".
 * @param {string | null | undefined} rrule
 * @param {number} start
 */
export function presetOf(rrule, start) {
  if (!rrule) return "none";
  const text = rrule.trim().toUpperCase();
  const bare = BARE[text];
  if (bare) return bare;
  return repeatPresets(start, "en", (id) => id).find((p) => p.rrule === text)?.id ?? "custom";
}

/** The reminder choices, in minutes before the start, for a timed and for an all-day event. */
export const REMINDERS = {
  timed: [
    { minutes: 0, id: "reminder.start" },
    { minutes: 5, id: "reminder.min5" },
    { minutes: 10, id: "reminder.min10" },
    { minutes: 15, id: "reminder.min15" },
    { minutes: 30, id: "reminder.min30" },
    { minutes: 60, id: "reminder.hour1" },
    { minutes: 120, id: "reminder.hour2" },
    { minutes: 1440, id: "reminder.day1" },
  ],
  allDay: [
    { minutes: -540, id: "reminder.sameDay" },
    { minutes: 900, id: "reminder.dayBefore" },
    { minutes: 9540, id: "reminder.weekBefore" },
  ],
};
