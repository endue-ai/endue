// Words and numbers people read: relative and absolute times, short ids, initials, the colour an
// author is drawn in, and counts. Pure functions, so the views and their tests agree.

import { COLORS } from "./graph.js";
import { lang, t } from "./words.js";

/** `3 min ago`, `yesterday`, `5 days ago`, then the date. Seconds since the epoch. */
export function relativeTime(/** @type {number} */ seconds, now = Date.now() / 1000) {
  const diff = Math.max(0, now - seconds);
  if (diff < 45) return t("time.now");
  if (diff < 90) return t("time.minutes", { count: 1 });
  if (diff < 3600) return t("time.minutes", { count: Math.round(diff / 60) });
  if (diff < 5400) return t("time.hours", { count: 1 });
  if (diff < 86_400) return t("time.hours", { count: Math.round(diff / 3600) });
  if (diff < 172_800) return t("time.yesterday");
  if (diff < 30 * 86_400) return t("time.days", { count: Math.round(diff / 86_400) });
  return shortDate(seconds);
}

/** `Nov 17, 2026`. */
export function shortDate(/** @type {number} */ seconds) {
  return new Date(seconds * 1000).toLocaleDateString(lang(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** `Nov 17, 2026, 14:05`. */
export function fullDate(/** @type {number} */ seconds) {
  return new Date(seconds * 1000).toLocaleString(lang(), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export const shortSha = (/** @type {string} */ sha) => sha.slice(0, 7);

/** Up to two letters of a name: `Ada Lovelace` → `AL`, `linus` → `L`. */
export function initials(/** @type {string} */ name) {
  const words = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** The same author is always the same of the eight chart colours. */
export function authorColor(/** @type {string} */ key) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return Math.abs(hash) % COLORS;
}

/** The theme token of colour `index` (0-based): `var(--desk-chart-1)`. */
export const chartColor = (/** @type {number} */ index) =>
  `var(--desk-chart-${(index % COLORS) + 1})`;

/** `1 file`, `3 files`. */
export const files = (/** @type {number} */ count) => t("count.files", { count });

/** The folder part of a path and its file name. */
export function splitPath(/** @type {string} */ path) {
  const at = path.lastIndexOf("/");
  return at < 0
    ? { dir: "", base: path }
    : { dir: path.slice(0, at + 1), base: path.slice(at + 1) };
}

/** The word for a change letter of status or diff --name-status. */
export const CHANGE_WORDS = Object.freeze({
  M: "change.modified",
  A: "change.added",
  D: "change.deleted",
  R: "change.renamed",
  C: "change.copied",
  T: "change.typeChanged",
  U: "change.unmerged",
  "?": "change.untracked",
});

/** What a conflicted file is, by its two-letter status code. */
export const conflictWord = (/** @type {string} */ code) => {
  return /^(DD|AU|UD|UA|DU|AA|UU)$/.test(code)
    ? t(`conflict.kind.${code.toLowerCase()}`)
    : t("conflict.kind.other");
};

export const changeWord = (/** @type {string} */ letter) =>
  t(CHANGE_WORDS[/** @type {keyof typeof CHANGE_WORDS} */ (letter)] ?? "change.other");
