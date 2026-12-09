// Words and times for the screen: people, dates relative to today, and when an invitation is, in the
// person's zone and, when it differs, the zone the organizer wrote. Pure functions over Intl.
import { localZone, toWall } from "./ical/values.js";
import { dateTimeFormat, systemLocale } from "./intl.js";

/**
 * @typedef {{ name?: string, email?: string }} PersonRef
 * @typedef {import("./ical/values.js").When} When
 * @typedef {import("./words.js").Say} Say
 * @typedef {{ locale?: string, zone?: string, now?: number }} Clock
 */

/** The subject the person reads: the message's, or the word for having none. @param {{ title: string, untitled?: true }} message @param {Say} t */
export const subjectOf = (message, t) => (message.untitled ? t("noSubject") : message.title);

/** "Mina <mina@example.com>", or whichever half there is. @param {PersonRef} person */
export function personLine(person) {
  const name = person.name?.trim();
  if (name && person.email) return `${name} <${person.email}>`;
  return name || person.email || "";
}

/** Several people, comma separated. @param {PersonRef[] | undefined} people */
export const peopleLine = (people) => (people ?? []).map(personLine).join(", ");

const sameDay = (/** @type {Date} */ a, /** @type {Date} */ b, /** @type {string} */ zone) =>
  dateTimeFormat("en-CA", { timeZone: zone }).format(a) ===
  dateTimeFormat("en-CA", { timeZone: zone }).format(b);

/**
 * A message's time for its list row: the time today, the weekday this week, else the date.
 * @param {string} iso an RFC 3339 time
 * @param {Clock} [clock]
 */
export function listTime(iso, clock = {}) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const now = new Date(clock.now ?? Date.now());
  const zone = clock.zone ?? localZone();
  const locale = clock.locale ?? systemLocale();
  if (sameDay(at, now, zone))
    return dateTimeFormat(locale, { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(
      at,
    );
  if (now.getTime() - at.getTime() < 6 * 86_400_000 && at.getTime() <= now.getTime())
    return dateTimeFormat(locale, { timeZone: zone, weekday: "short" }).format(at);
  const year = at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" };
  return dateTimeFormat(locale, { timeZone: zone, month: "short", day: "numeric", ...year }).format(
    at,
  );
}

/**
 * A message's full time for the reader: "Fri, 30 Oct 2026, 08:12".
 * @param {string} iso
 * @param {Clock} [clock]
 */
export function fullTime(iso, clock = {}) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return dateTimeFormat(clock.locale ?? systemLocale(), {
    timeZone: clock.zone ?? localZone(),
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

/** A wall time (ms as if UTC) as a date in words. */
const wallDate = (/** @type {number} */ wall, /** @type {string} */ locale) =>
  dateTimeFormat(locale, {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(wall);
const wallClock = (/** @type {number} */ wall, /** @type {string} */ locale) =>
  dateTimeFormat(locale, {
    timeZone: "UTC",
    hour: "2-digit",
    minute: "2-digit",
  }).format(wall);

/**
 * When an invitation is, as one line, plus the organizer's wall time when it was written in another
 * zone, and a note for a floating or an approximately placed time.
 * @param {{ start: When, end: When, allDay: boolean }} span
 * @param {Clock} clock
 * @param {Say} t
 * @returns {{ line: string, elsewhere?: string, note?: string }}
 */
export function whenLine({ start, end, allDay }, clock, t) {
  const locale = clock.locale ?? systemLocale();
  const zone = clock.zone ?? localZone();
  if (allDay) {
    const last = end.wall - 86_400_000;
    const line =
      last <= start.wall
        ? t("when.allDay", { date: wallDate(start.wall, locale) })
        : t("when.allDays", { from: wallDate(start.wall, locale), to: wallDate(last, locale) });
    return { line };
  }
  const from = start.utc === undefined ? start.wall : toWall(start.utc, zone);
  const to = end.utc === undefined ? end.wall : toWall(end.utc, zone);
  const oneDay = wallDate(from, locale) === wallDate(to, locale);
  const line = oneDay
    ? t("when.day", {
        date: wallDate(from, locale),
        start: wallClock(from, locale),
        end: wallClock(to, locale),
      })
    : t("when.days", {
        fromDate: wallDate(from, locale),
        fromTime: wallClock(from, locale),
        toDate: wallDate(to, locale),
        toTime: wallClock(to, locale),
      });
  /** @type {{ line: string, elsewhere?: string, note?: string }} */
  const out = { line };
  if (start.floating) out.note = t("when.floating");
  else if (start.approximate) out.note = t("when.approximate", { zone: start.zone ?? "" });
  else if (start.zone && start.zone !== zone && start.zone !== "UTC")
    out.elsewhere = t("when.elsewhere", {
      start: wallClock(start.wall, locale),
      end: wallClock(end.wall, locale),
      zone: start.zone,
    });
  return out;
}
