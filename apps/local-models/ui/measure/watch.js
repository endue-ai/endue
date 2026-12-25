// The readings while a run goes on: the most memory the server held, the least that was free and the
// highest pressure, looked at again and again, and the moment the OS calls its pressure critical.

/**
 * @typedef {import("../live/reading.js").Readings} Readings
 * @typedef {{ peakBytes: number | null, lowestFreeBytes: number | null, pressure: string | null }} Seen
 */

const PACE_MS = 500;
const LEVELS = ["normal", "warning", "critical"];

/** A reading's value, or null when it is missing. @param {import("../live/reading.js").Reading | undefined} reading @returns {any} */
export const valueIn = (reading) => (reading && "value" in reading ? reading.value : null);

/**
 * @param {{
 *   clock: import("../live/reading.js").Clock,
 *   look: () => Promise<Readings>,
 *   onCritical: () => void,
 * }} deps
 */
export function createWatch({ clock, look, onCritical }) {
  /** @type {Seen} */
  const seen = { peakBytes: null, lowestFreeBytes: null, pressure: null };
  let on = false;
  /** @type {any} */
  let timer;
  /** @type {Promise<void> | undefined} */
  let running;

  /** @param {Readings} readings */
  function take({ memory, free, pressure }) {
    const [held, left, level] = [valueIn(memory), valueIn(free), valueIn(pressure)];
    if (held !== null) seen.peakBytes = Math.max(seen.peakBytes ?? 0, held);
    if (left !== null)
      seen.lowestFreeBytes = Math.min(seen.lowestFreeBytes ?? Number.POSITIVE_INFINITY, left);
    if (LEVELS.indexOf(level) > LEVELS.indexOf(seen.pressure ?? "")) seen.pressure = level;
    if (level === "critical") onCritical();
  }

  /** Look once more, after the look that runs. */
  async function now() {
    while (running) await running;
    running = look()
      .then(
        (readings) => on && take(readings),
        () => {},
      )
      .finally(() => {
        running = undefined;
      });
    await running;
  }

  async function again() {
    await now();
    if (on) timer = clock.setTimeout(() => void again(), PACE_MS);
  }

  return {
    seen: /** @type {Readonly<Seen>} */ (seen),
    take,
    now,
    start() {
      on = true;
      void again();
    },
    stop() {
      on = false;
      clock.clearTimeout(timer);
    },
  };
}
