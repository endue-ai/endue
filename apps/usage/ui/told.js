// What a change of the limits has to tell, once each: a window crossing a threshold, a window the
// current pace reaches before it resets, and (when asked for) a window that was high and has reset.
// A window's period is its reset time: a later one starts a new period, in which every threshold can
// be told again. Pure: the record of what was told goes in and the next one comes out.
import { gaugeOf } from "./pace.js";

const MINUTE = 60_000;

/**
 * @typedef {import("./app.js").AccountLimits} AccountLimits
 * @typedef {import("./pace.js").Gauge} Gauge
 * @typedef {{ period: string, marks: string[], percent?: number }} Record
 * @typedef {{ [key: string]: Record }} Told
 * @typedef {{
 *   kind: "threshold" | "ahead" | "reset", agent: AccountLimits["agent"], account: string,
 *   gauge: Gauge, threshold?: number,
 * }} Item
 * @typedef {{ warnAt: number[], warnAhead: number, reset: boolean }} Rules
 */

/** The thresholds as whole percents from 1 to 100, low to high. @param {unknown} value */
export function thresholdsOf(value) {
  const list = Array.isArray(value) ? value : [80, 95];
  return [...new Set(list.filter((n) => typeof n === "number" && n > 0 && n <= 100))].sort(
    (a, b) => a - b,
  );
}

/**
 * What `limits` has to tell at `now` against `told`, and the record after it.
 * @param {Told} told
 * @param {AccountLimits[]} limits
 * @param {number} now
 * @param {Rules} rules
 * @returns {{ items: Item[], told: Told }}
 */
export function newsOf(told, limits, now, rules) {
  /** @type {Item[]} */
  const items = [];
  /** @type {Told} */
  const next = { ...told };
  const lowest = rules.warnAt[0];
  for (const one of limits) {
    for (const window of one.windows) {
      const key = `${one.account}:${window.id}`;
      const period = window.resetsAt ?? "";
      const gauge = gaugeOf(window, now);
      const item = (/** @type {Item["kind"]} */ kind, /** @type {number} */ threshold = 0) =>
        items.push({
          ...{ kind, agent: one.agent, account: one.account, gauge },
          ...(threshold ? { threshold } : {}),
        });
      let record = told[key];
      const high = (record?.percent ?? 0) >= (lowest ?? Number.POSITIVE_INFINITY);
      // Reset: a new period, or the core saying the old one ended with no report since.
      if (record && (record.period !== period || gauge.stale === "reset")) {
        if (rules.reset && high && !record.marks.includes("reset")) item("reset");
        record =
          record.period === period
            ? { ...record, marks: [...record.marks, "reset"] }
            : { period, marks: [] };
      }
      record ??= { period, marks: [] };
      if (gauge.stale !== undefined || gauge.percent === undefined) {
        next[key] = record;
        continue;
      }
      const percent = gauge.percent;
      const marks = new Set(record.marks);
      const crossed = rules.warnAt.filter((at) => percent >= at && !marks.has(String(at)));
      if (crossed.length > 0) {
        item("threshold", Math.max(...crossed));
        for (const at of crossed) marks.add(String(at));
      }
      const ahead = gauge.forecast;
      if (
        rules.warnAhead > 0 &&
        ahead?.state === "reached" &&
        ahead.at - now <= rules.warnAhead * MINUTE &&
        percent < 100 &&
        !marks.has("ahead")
      ) {
        item("ahead");
        marks.add("ahead");
      }
      next[key] = { period, marks: [...marks], percent };
    }
  }
  return { items, told: next };
}
