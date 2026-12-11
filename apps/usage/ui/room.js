// Which account has room, by the gauges' own arithmetic: each account's fresh windows at a moment,
// the soonest it reaches one of them at its pace, and the percent left in its tightest. Advice for
// the person's notices and for agents (endue.usage.left's `room`); nothing is refused because of it.
import { gaugeOf, tightest } from "./pace.js";

/**
 * @typedef {import("./app.js").AccountLimits} AccountLimits
 * @typedef {{
 *   agent: AccountLimits["agent"], account: string, gauge: import("./pace.js").Gauge,
 *   reachedAt: number | undefined, full: boolean,
 * }} Room
 */

/**
 * The room of each account that has a fresh window with a percent, the most room first: an account
 * that reaches none of its windows before they reset first, then the one that reaches one latest;
 * among equals the lower percent used.
 * @param {AccountLimits[]} limits
 * @param {number} now
 * @returns {Room[]}
 */
export function roomOf(limits, now) {
  /** @type {Room[]} */
  const found = [];
  for (const one of limits) {
    const gauges = one.windows
      .map((window) => gaugeOf(window, now))
      .filter((gauge) => gauge.stale === undefined && gauge.percent !== undefined);
    const top = tightest(gauges);
    if (!top) continue;
    const reached = gauges.flatMap((gauge) =>
      gauge.forecast?.state === "reached" ? [gauge.forecast.at] : [],
    );
    found.push({
      ...{ agent: one.agent, account: one.account, gauge: top },
      reachedAt: reached.length > 0 ? Math.min(...reached) : undefined,
      full: gauges.some((gauge) => (gauge.percent ?? 0) >= 100),
    });
  }
  const until = (/** @type {Room} */ room) =>
    room.full ? 0 : (room.reachedAt ?? Number.POSITIVE_INFINITY);
  return found.sort(
    (a, b) =>
      until(b) - until(a) ||
      (a.gauge.percent ?? 0) - (b.gauge.percent ?? 0) ||
      a.account.localeCompare(b.account),
  );
}

/**
 * Whether an account lasts `minutes` from `now`: none of its windows is full or reached by then.
 * @param {Room} room
 * @param {number} now
 * @param {number} minutes
 */
export const lasts = (room, now, minutes) =>
  !room.full && (room.reachedAt === undefined || room.reachedAt > now + minutes * 60_000);
