// A limit window as a gauge: how much is used, where an even pace would be by now, how long until it
// resets, how fast it is used and whether that pace reaches the limit first. All from what the
// program stated (agents.limits, #864); nothing is guessed. A window past its reset has no percent:
// it waits for the program's next report.

/** The burn rate is read over this much of the window's latest readings. */
export const PACE_MS = 30 * 60_000;
/** With readings spanning less than this, there is not enough activity to tell. */
export const ENOUGH_MS = 10 * 60_000;
const HOUR = 3_600_000;

/**
 * @typedef {{ at: string, usedPercent: number }} Sample
 * @typedef {{
 *   id: string, label: string, usedPercent: number, windowMinutes?: number, resetsAt?: string,
 *   asOf: string, source: "session" | "reporter", stale: boolean, staleReason?: "aged" | "reset",
 *   samples?: Sample[],
 * }} LimitWindow
 * @typedef {{ state: "reached", at: number } | { state: "lasts" } | { state: "unknown" }} Forecast
 * @typedef {{
 *   id: string, label: string, minutes: number | undefined, source: LimitWindow["source"],
 *   asOf: number, percent: number | undefined, tick: number | undefined, reset: number | undefined,
 *   left: number | undefined, burn: number | undefined, forecast: Forecast | undefined,
 *   hollow: boolean, stale: "aged" | "reset" | undefined,
 * }} Gauge
 */

const clamp = (/** @type {number} */ value, low = 0, high = 100) =>
  Math.min(high, Math.max(low, value));

/** The readings of the last half hour, the oldest first: the samples and the newest. */
export function readings(/** @type {LimitWindow} */ window, /** @type {number} */ now) {
  const all = [...(window.samples ?? []), { at: window.asOf, usedPercent: window.usedPercent }];
  return all
    .map((one) => ({ at: Date.parse(one.at), percent: one.usedPercent }))
    .filter(({ at }) => at <= now && at >= now - PACE_MS)
    .sort((a, b) => a.at - b.at);
}

/**
 * Percent an hour: the rise between the oldest and the newest reading of the last half hour, or
 * undefined when they span under ten minutes.
 * @param {LimitWindow} window
 * @param {number} now
 */
export function burnOf(window, now) {
  const seen = readings(window, now);
  const [first, last] = [seen[0], seen[seen.length - 1]];
  if (!first || !last || last.at - first.at < ENOUGH_MS) return undefined;
  return ((last.percent - first.percent) / (last.at - first.at)) * HOUR;
}

/**
 * The window as a gauge at `now`.
 * @param {LimitWindow} window
 * @param {number} now
 * @returns {Gauge}
 */
export function gaugeOf(window, now) {
  const reset = window.resetsAt ? Date.parse(window.resetsAt) : undefined;
  const length = window.windowMinutes ? window.windowMinutes * 60_000 : undefined;
  // Past its reset, a window is unknown until the program states it again, here as in the core.
  const over = window.staleReason === "reset" || (reset !== undefined && now >= reset);
  const timed = reset !== undefined && length !== undefined && !over;
  const percent = over ? undefined : clamp(window.usedPercent);
  const burn = over ? undefined : burnOf(window, now);
  /** @type {Forecast | undefined} */
  let forecast;
  if (timed && percent !== undefined) {
    if (percent >= 100) forecast = { state: "reached", at: Date.parse(window.asOf) };
    else if (burn === undefined) forecast = { state: "unknown" };
    else if (burn <= 0) forecast = { state: "lasts" };
    else {
      const at = now + ((100 - percent) / burn) * HOUR;
      forecast = at >= reset ? { state: "lasts" } : { state: "reached", at };
    }
  }
  const stale = over ? "reset" : window.stale ? (window.staleReason ?? "aged") : undefined;
  return {
    ...{ id: window.id, label: window.label, minutes: window.windowMinutes },
    ...{ source: window.source, asOf: Date.parse(window.asOf) },
    ...{ percent, reset: over ? undefined : reset, burn, forecast },
    tick: timed ? clamp((now - (reset - length)) / length, 0, 1) : undefined,
    left: timed ? Math.max(0, reset - now) : undefined,
    hollow: stale !== undefined,
    stale,
  };
}

/**
 * An account's tightest window: the most used of those with a percent, the sooner reset first.
 * @param {Gauge[]} gauges
 */
export function tightest(gauges) {
  const known = gauges.filter((one) => one.percent !== undefined);
  return known.sort(
    (a, b) =>
      (b.percent ?? 0) - (a.percent ?? 0) ||
      (a.reset ?? Number.POSITIVE_INFINITY) - (b.reset ?? Number.POSITIVE_INFINITY),
  )[0];
}
