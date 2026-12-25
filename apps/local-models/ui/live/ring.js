// The session's ring: each model's readings of the last ten minutes, in memory only.
import { CLOCK } from "./reading.js";

export const KEPT_MS = 10 * 60_000;

/** @typedef {{ at: number, readings: import("./reading.js").Readings }} Point */

export function createRing(clock = CLOCK) {
  /** @type {Map<string, Point[]>} */
  const rings = new Map();

  function prune() {
    for (const [key, points] of rings) {
      const first = points.findIndex((point) => clock.now() - point.at <= KEPT_MS);
      if (first < 0) rings.delete(key);
      else points.splice(0, first);
    }
  }

  return {
    /** @param {import("./reading.js").Sample} sample */
    add({ at, models }) {
      for (const { key, readings } of models) {
        const points = rings.get(key) ?? [];
        points.push({ at, readings });
        rings.set(key, points);
      }
      prune();
    },
    /** A model's points, oldest first. @param {string} key @returns {readonly Point[]} */
    points(key) {
      prune();
      return rings.get(key) ?? [];
    },
    clear: () => rings.clear(),
  };
}
