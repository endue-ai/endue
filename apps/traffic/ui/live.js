// What each destination does now, from the looks: its rates each way, its open connections, ports and
// processes, and when it last moved a byte. One with nothing open is gone 30 seconds after that.
import { placeOf } from "./journal-lines.js";

export const FADE_MS = 30_000;

/**
 * A destination as the looks see it. `lastByte` is the last look in which it moved a byte, opened a
 * connection or held one whose counters the system does not keep.
 * @typedef {{ id: string, owner: import("@endue-ai/owners/types.js").Owner, address: string,
 *   name?: string, rateIn: number, rateOut: number, open: number, ports: number[],
 *   processes: Array<{ pid: number | null, process: string, started?: string }>, firstSeen: number,
 *   lastByte: number }} Live
 */

export function createLive() {
  /** @type {Map<string, Live>} */
  let kept = new Map();
  let last = Number.NEGATIVE_INFINITY;

  /** Whether one of a look's connections did something. @param {import("./model.js").Connection} one @param {number} at */
  const moved = (one, at) =>
    one.firstSeen === at ||
    (one.movedIn ?? 0) + (one.movedOut ?? 0) > 0 ||
    (one.movedIn === null && one.movedOut === null);

  return {
    /** Take a look in; whether it is one not taken yet. @param {import("./model.js").Look} look */
    take(look) {
      if (look.at === last) return false;
      last = look.at;
      /** @type {Map<string, Live & { moved: boolean }>} */
      const now = new Map();
      for (const one of look.connections) {
        if (one.zone !== "outside") continue;
        const id = placeOf(one.owner, one.remote);
        const was = now.get(id);
        const entry = was ?? {
          ...{ id, owner: one.owner, address: one.remote, rateIn: 0, rateOut: 0, open: 0 },
          ...{
            ports: [],
            processes: [],
            firstSeen: one.firstSeen,
            lastByte: look.at,
            moved: false,
          },
        };
        entry.open += 1;
        entry.rateIn += one.rateIn ?? 0;
        entry.rateOut += one.rateOut ?? 0;
        if (!entry.ports.includes(one.port)) entry.ports.push(one.port);
        const process = one.process;
        if (process && !entry.processes.some(({ pid }) => pid === one.pid))
          entry.processes.push({
            ...{ pid: one.pid, process },
            ...(one.started ? { started: one.started } : {}),
          });
        entry.name ??= one.name;
        entry.firstSeen = Math.min(entry.firstSeen, one.firstSeen);
        entry.moved ||= moved(one, look.at);
        now.set(id, entry);
      }
      const next = new Map();
      for (const [id, entry] of kept)
        if (!now.has(id) && look.at - entry.lastByte < FADE_MS)
          next.set(id, { ...entry, open: 0, rateIn: 0, rateOut: 0 });
      for (const [id, { moved: did, ...entry }] of now) {
        const was = kept.get(id);
        entry.ports.sort((a, b) => a - b);
        entry.firstSeen = Math.min(entry.firstSeen, was?.firstSeen ?? entry.firstSeen);
        entry.lastByte = did ? look.at : (was?.lastByte ?? look.at);
        next.set(id, entry);
      }
      kept = next;
      return true;
    },
    /** The destinations at a time: those with a connection open, and those quiet for under 30 s. */
    at: (/** @type {number} */ now) =>
      [...kept.values()].filter((one) => one.open > 0 || now - one.lastByte < FADE_MS),
    /** When the next one goes, or undefined. */
    nextGone(/** @type {number} */ now) {
      const ends = [...kept.values()]
        .filter((one) => one.open === 0 && now - one.lastByte < FADE_MS)
        .map((one) => one.lastByte + FADE_MS);
      return ends.length > 0 ? Math.min(...ends) : undefined;
    },
    /** The journal was cleared: what was seen goes with it. */
    clear() {
      kept = new Map();
    },
  };
}
