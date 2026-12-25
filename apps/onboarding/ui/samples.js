// Sample data behind the stubbed folder picker and connectors, until they reach the real ones. No DOM.
import { t } from "./words.js";

/** Tomorrow's sample schedule, in the desk's language. */
export const CALENDAR = {
  get day() {
    return t("sample.day");
  },
  get events() {
    return [
      { start: "09:00", end: "09:15", title: t("sample.standUp") },
      { start: "10:00", end: "11:00", title: t("sample.designReview") },
      { start: "10:30", end: "11:00", title: t("sample.callWithSam") },
      { start: "14:00", end: "16:00", title: t("sample.focusTime") },
    ];
  },
};

/** A sample folder: file names stay as they are, the rest reads in the desk's language. */
export const FOLDER = {
  get name() {
    return t("sample.folder");
  },
  files: 128,
  get changed() {
    return [
      { name: "Launch checklist.md", when: t("sample.thisMorning") },
      { name: "Q4 plan.md", when: t("sample.yesterday") },
      { name: "Pricing notes.txt", when: t("sample.twoDaysAgo") },
    ];
  },
};

/** The week's days, Monday first. */
export const WEEK = {
  [Symbol.iterator]: function* () {
    for (const day of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) yield t(`sample.${day}`);
  },
};

export const minutes = (time) => {
  const [hours = 0, mins = 0] = time.split(":").map(Number);
  return hours * 60 + mins;
};

const clock = (total) =>
  `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;

/** The first two events that overlap, earlier first, or null when the day is clear. */
export function findOverlap(events) {
  const sorted = [...events].sort((a, b) => minutes(a.start) - minutes(b.start));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const [first, second] = [sorted[i], sorted[j]];
      if (first && second && minutes(second.start) < minutes(first.end)) return [first, second];
    }
  }
  return null;
}

/** `event` moved to start when `before` ends, keeping its length. */
export function moveAfter(event, before) {
  const length = minutes(event.end) - minutes(event.start);
  const start = minutes(before.end);
  return { ...event, start: clock(start), end: clock(start + length) };
}
