// The readings of the whole computer, the same for every model on it: memory pressure, free memory
// and swap, GPU use and memory, the power source and the thermal state. macOS has its programs; on
// another platform only nvidia-smi reads anything, where it is installed, and the rest is missing.
import { READERS } from "./os.js";
import { missing, REASONS } from "./reading.js";

/** @typedef {import("./reading.js").Readings} Readings */

/** @typedef {keyof typeof READERS & ("memory" | "gpu" | "nvidia" | "power" | "thermal")} Part */

/** @type {Record<string, Part[]>} */
const BY_PLATFORM = { mac: ["memory", "gpu", "power", "thermal"], other: ["nvidia"] };

/**
 * @param {{
 *   run: import("./programs.js").Run,
 *   clock: import("./reading.js").Clock,
 *   platform: "mac" | "other",
 *   signal: AbortSignal,
 *   only?: Part[],
 * }} deps `only` some of it, when not all is wanted.
 * @returns {Promise<Readings>}
 */
export async function readMachine({ run, clock, platform, signal, only }) {
  // What no reader says is missing in the platform's words.
  const none = {
    ...READERS.memory.read(undefined, clock.now()),
    ...READERS.gpu.read(undefined, clock.now()),
  };
  const read = await Promise.all(
    (BY_PLATFORM[platform] ?? [])
      .filter((name) => !only || only.includes(name))
      .map(async (name) => {
        const reader = READERS[name];
        const output = await run(reader, signal);
        if (output !== "refused") return reader.read(output, clock.now());
        const keys = Object.keys(reader.read(undefined, clock.now()));
        return Object.fromEntries(keys.map((key) => [key, missing(REASONS.permission)]));
      }),
  );
  return Object.assign(none, ...read);
}
