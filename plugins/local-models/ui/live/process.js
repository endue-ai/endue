// The memory a server's process holds: the process the plugin started, or else the one that listens
// on the server's port, looked up again now and then and at once when it has ended.
import { isLocalHost } from "../net.js";
import { READERS } from "./os.js";
import { missing, REASONS } from "./reading.js";

/** How long the process found on a port is taken to hold it. */
const HELD_MS = 10_000;

/**
 * @param {{ run: import("./programs.js").Run, clock: import("./reading.js").Clock, platform: "mac" | "other" }} deps
 */
export function createFollower({ run, clock, platform }) {
  /** @type {Map<string, { pid: number, at: number }>} */
  const held = new Map();

  /** @param {number} pid @param {AbortSignal} signal */
  async function sizeOf(pid, signal) {
    const output = await run(READERS.process, signal, pid);
    return output === "refused"
      ? missing(REASONS.permission)
      : READERS.process.read(output, clock.now(), pid);
  }

  /**
   * @param {{ id: string, host: string, port: number, pid?: number }} server @param {AbortSignal} signal
   * @returns {Promise<import("./reading.js").Reading>}
   */
  return async function follow({ id, host, port, pid }, signal) {
    if (!isLocalHost(host)) return missing(REASONS.remote);
    if (platform !== "mac") return missing(REASONS.memory);
    if (pid !== undefined) return sizeOf(pid, signal);

    const known = held.get(id);
    if (known && clock.now() - known.at < HELD_MS) {
      const reading = await sizeOf(known.pid, signal);
      if (!("missing" in reading) || reading.missing !== REASONS.ended) return reading;
    }
    held.delete(id);
    const output = await run(READERS.holder, signal, port);
    if (output === "refused") return missing(REASONS.permission);
    const address = host.toLowerCase() === "localhost" ? "127.0.0.1" : host;
    const found = READERS.holder.read(output, address, port);
    if ("missing" in found) return found;
    held.set(id, { pid: found.pid, at: clock.now() });
    return sizeOf(found.pid, signal);
  };
}
