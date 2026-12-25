// The Routines window's words (messages/<language>.json): what the page says, and when a routine
// runs, what starts it and what it reads, each as a sentence in the desk's language.

/**
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {{ t: Say, language: string }} Words
 */

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"];
const DAYS = [...WEEKDAYS, "sat", "sun"];
/** A Monday, at noon in UTC: the first of the seven days a weekday's name is read from. */
const MONDAY = Date.UTC(2026, 11, 14, 12);

/** Put the page's own words in, as the desk's language says them. @param {Document} doc @param {Words} words */
export function label(doc, { t, language }) {
  doc.documentElement.lang = language;
  doc.title = t("title");
  for (const node of doc.querySelectorAll("[data-t]"))
    node.textContent = t(/** @type {HTMLElement} */ (node).dataset.t ?? "");
  for (const node of doc.querySelectorAll("[data-t-label]"))
    node.setAttribute("aria-label", t(/** @type {HTMLElement} */ (node).dataset.tLabel ?? ""));
  for (const node of doc.querySelectorAll("[data-example]"))
    node.setAttribute("placeholder", t(/** @type {HTMLElement} */ (node).dataset.example ?? ""));
}

/** A weekday's short name in the desk's language. @param {string} day @param {string} language */
function dayName(day, language) {
  const at = DAYS.indexOf(day);
  if (at < 0) return day;
  const name = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  return name.format(MONDAY + at * 86_400_000);
}

/** Kinds of items, and where they come from. @param {any} of @param {Say} t */
function itemsText(of, t) {
  const kinds = (of.kinds ?? []).map((/** @type {string} */ kind) => t(`kind.${kind}`)).join(", ");
  const from = of.sources?.length ? of.sources.join(", ") : "";
  return from ? t("items.from", { kinds, from }) : t("items.any", { kinds });
}

/** What starts a routine an event starts, in words (ADR 0501). @param {any} on @param {Say} t */
function onText(on, t) {
  if (on.items) return t("when.items", { items: itemsText(on.items, t) });
  if (on.calendar) return t("when.calendar", { count: on.calendar.before });
  if (on.path) return t("when.path", { path: on.path.path });
  if (on.ended?.run) return t("when.run", { run: on.ended.run });
  return t("when.program", { program: on.ended?.command ?? "" });
}

/** What a routine reads under its own grant. @param {any[] | undefined} reads @param {Words} words */
export function readsText(reads, { t }) {
  const parts = (reads ?? []).map((/** @type {any} */ read) =>
    read.permission === "fs:read" ? read.paths.join(", ") : itemsText(read, t),
  );
  return parts.length ? t("reads", { what: parts.join("; ") }) : "";
}

/** When a routine runs. @param {any} when @param {Words} words */
export function whenText(when, { t, language }) {
  if (when.on) return onText(when.on, t);
  if (when.every) return t("when.every", { count: when.every });
  const days = /** @type {string[]} */ (when.days ?? []);
  const times = (when.at ?? []).join(", ");
  const zone = when.zone ?? "";
  if (days.length === 0 || days.length === 7) return t("when.daily", { times, zone });
  if (days.length === 5 && WEEKDAYS.every((day) => days.includes(day)))
    return t("when.weekdays", { times, zone });
  const named = days.map((day) => dayName(day, language)).join(", ");
  return t("when.days", { times, days: named, zone });
}

/** A moment as the desk's language writes it. @param {string} at @param {string} language */
export const momentText = (at, language) =>
  new Date(at).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
