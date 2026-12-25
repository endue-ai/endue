// The sweep: a review of everything left behind as the newest sample has it, none checked, and the
// sum of what is checked. Its Stop is the stop of PT-03 for the checked ones, in one review, each with
// the same-process check: the list keeps each process's start time from when it was opened.
import { leftOf } from "./left.js";

/** @typedef {import("./left.js").Left} Left */

/**
 * @param {{
 *   state: { sample: import("./look.js").Sample | null, rows: import("./model.js").Row[] },
 *   stops: ReturnType<typeof import("./stops.js").createStops>,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   platform: string | undefined,
 *   clock: import("./sampler.js").Clock,
 *   tell: () => void,
 * }} deps
 */
export function createSweep({ state, stops, say, platform, clock, tell }) {
  /** What the open sweep lists, or null when it is closed. @type {Left[] | null} */
  let items = null;
  /** The pids checked. @type {Set<number>} */
  let checked = new Set();
  let at = 0;

  const add = (/** @type {Left[]} */ list) => list.reduce((sum, { memory }) => sum + memory, 0);

  const sweep = {
    /** Whether it is open. */
    shown: () => items !== null,
    /** What it lists. */
    items: () => items ?? [],
    /** When it was opened, for the ages it says. */
    at: () => at,
    /** Whether anything is left behind now. */
    any: () => (state.sample?.answer.processes ?? []).some((one) => one.left),
    /** Open it on the newest sample, with nothing checked. */
    open() {
      const processes = state.sample?.answer.processes ?? [];
      items = leftOf(processes, state.rows, { say, platform });
      checked = new Set();
      at = clock.now();
      tell();
    },
    /** @param {number} pid @param {boolean} on */
    check(pid, on) {
      if (!items?.some((one) => one.pid === pid)) return;
      if (on) checked.add(pid);
      else checked.delete(pid);
      tell();
    },
    checked: (/** @type {number} */ pid) => checked.has(pid),
    /** The memory of what is checked, in bytes. */
    sum: () => add(sweep.items().filter(({ pid }) => checked.has(pid))),
    /** The memory of everything it lists, in bytes. */
    total: () => add(sweep.items()),
    close() {
      items = null;
      checked = new Set();
      tell();
    },
    /** Stop the checked ones through PT-03's review; answers what came of it. */
    async stop() {
      const targets = sweep
        .items()
        .filter(({ pid }) => checked.has(pid))
        .map(({ pid, started }) => ({ pid, started }));
      if (targets.length === 0) return undefined;
      sweep.close();
      const done = stops.open(targets, { asker: "person" });
      const confirmed = await stops.confirm();
      return confirmed ?? done;
    },
  };
  return sweep;
}
