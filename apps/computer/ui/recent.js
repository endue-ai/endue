// What agents did lately, as the page lists it: the same act of the same agent in the same app,
// one after another, is one row with how many times it ran, at the time of the newest.
import { actText } from "./acts.js";

/**
 * @typedef {import("./page.js").ActRow} ActRow
 * @typedef {ActRow & { count: number }} Grouped
 * @typedef {import("./words.js").Say} Say
 */

/** `rows`, newest first, with runs of the same act made one. @param {ActRow[]} rows */
export function grouped(rows) {
  /** @type {Grouped[]} */
  const out = [];
  for (const row of rows) {
    const last = out.at(-1);
    const same =
      last &&
      last.who === row.who &&
      last.what === row.what &&
      last.app === row.app &&
      last.state === row.state;
    if (same) last.count += 1;
    else out.push({ ...row, count: 1 });
  }
  return out;
}

/** A row in words: who did what, and in which app unless the act already names it. */
export function rowText(/** @type {ActRow} */ row, /** @type {Say} */ t) {
  const what = actText(row.what, t);
  const { who, app } = row;
  return app && !what.includes(app)
    ? t("recent.rowIn", { who, what, app })
    : t("recent.row", { who, what });
}
