// The connections across samples: which one is which, how many bytes went since the sample before, and
// since when it is seen.
import { zoneOf } from "./zones.js";

/**
 * What a look cannot tell: a connection that opened and closed between two is missed; what is said
 * inside one, and every process of the computer's other users, are not read.
 */
export const LIMITS = { shortLived: true, contents: false, otherUsers: false };

/**
 * How long a connection that is missing from the samples is remembered. The system leaves one out now
 * and then, and all it ever carried is not new when it is back.
 */
const REMEMBER_MS = 5 * 60_000;

/**
 * A connection now. `bytesIn` and `bytesOut` are the system's counters, `movedIn` and `movedOut` what
 * they grew by since the sample before, `rateIn` and `rateOut` that a second. Null is not known.
 * @typedef {import("@endue-ai/owners/types.js").Owner} Owner
 * @typedef {{ id: string, pid: number | null, process: string | null, started?: string, owner: Owner,
 *   remote: string,
 *   name?: string, port: number, protocol: "tcp" | "udp", state: string | null,
 *   zone: import("./zones.js").Zone, bytesIn: number | null, bytesOut: number | null,
 *   movedIn: number | null, movedOut: number | null, rateIn: number | null, rateOut: number | null,
 *   firstSeen: number, lastSeen: number }} Connection
 */

/**
 * One look: every connection, those to another machine, how many stay inside, and how much of its
 * table the system refused.
 * @typedef {{ at: number, all: Connection[], connections: Connection[],
 *   counts: { computer: number, network: number }, refused: number, partial: boolean }} Look
 */

/** Two ends are what a connection is: the system may name its process in one sample and not in the next. */
const keyOf = (/** @type {import("./readers.js").Row} */ row) =>
  `${row.protocol} ${row.localAddress} ${row.localPort} ${row.address} ${row.port}`;

const fell = (/** @type {number | null} */ now, /** @type {number | null} */ before) =>
  now !== null && before !== null && now < before;

export function createModel() {
  /** @type {Map<string, Connection>} */
  let known = new Map();
  let first = true;

  /**
   * How much a counter grew. All of a connection that came since the last look is new; what those of
   * the first look carried before it is nobody's.
   */
  function grew(
    /** @type {number | null} */ now,
    /** @type {Connection | undefined} */ before,
    /** @type {"bytesIn" | "bytesOut"} */ counter,
  ) {
    if (now === null) return null;
    if (before) return now - (before[counter] ?? now);
    return first ? 0 : now;
  }

  return {
    /** @param {import("./look.js").Sample} sample @returns {Look} */
    take({ at, rows, refused, owners, starts }) {
      /** @type {Map<string, Connection>} */
      const now = new Map();
      for (const row of rows) {
        const key = keyOf(row);
        const was = known.get(key);
        // A counter that went back is another connection's, with the same two ends.
        const same = was && !fell(row.bytesIn, was.bytesIn) && !fell(row.bytesOut, was.bytesOut);
        const before = same ? was : undefined;
        const movedIn = grew(row.bytesIn, before, "bytesIn");
        const movedOut = grew(row.bytesOut, before, "bytesOut");
        const seconds = before ? (at - before.lastSeen) / 1000 : 0;
        const rate = (/** @type {number | null} */ moved) =>
          moved === null || seconds <= 0 ? null : moved / seconds;
        const firstSeen = before?.firstSeen ?? at;
        now.set(key, {
          id: `${key} ${firstSeen}`,
          pid: row.pid ?? before?.pid ?? null,
          process: row.process ?? before?.process ?? null,
          ...startOf(row.pid ?? before?.pid ?? null, starts, before),
          owner: ownerOf(row, owners, before),
          remote: row.address,
          ...(row.name ? { name: row.name } : {}),
          ...{ port: row.port, protocol: row.protocol, state: row.state },
          ...{ zone: zoneOf(row.address), bytesIn: row.bytesIn, bytesOut: row.bytesOut },
          ...{ movedIn, movedOut, rateIn: rate(movedIn), rateOut: rate(movedOut) },
          ...{ firstSeen, lastSeen: at },
        });
      }
      const gone = [...known].filter(
        ([key, { lastSeen }]) => !now.has(key) && Math.abs(at - lastSeen) < REMEMBER_MS,
      );
      known = new Map([...gone, ...now]);
      first = false;
      const all = [...now.values()];
      const count = (/** @type {string} */ zone) => all.filter((one) => one.zone === zone).length;
      return {
        ...{ at, all, refused, partial: refused > 0 },
        connections: all.filter((one) => one.zone !== "computer"),
        counts: { computer: count("computer"), network: count("network") },
      };
    },
  };
}

/** When a connection's process started, as Ports names a process with its pid. */
function startOf(
  /** @type {number | null} */ pid,
  /** @type {Map<number, string> | undefined} */ starts,
  /** @type {Connection | undefined} */ before,
) {
  const started = (pid !== null && starts?.get(pid)) || before?.started;
  return started ? { started } : {};
}

/**
 * Who owns a connection's process. One the system does not name is not the person's, and neither is
 * the system's own, 0.
 * @param {import("./readers.js").Row} row @param {Map<number, Owner>} owners
 * @param {Connection | undefined} before
 * @returns {Owner}
 */
function ownerOf({ pid }, owners, before) {
  const now = pid === null ? undefined : owners.get(pid);
  return now ?? before?.owner ?? { kind: pid ? "unknown" : "system" };
}
