// What the journal is made of: a line for each minute, owner and destination, and one a minute for each
// zone that is no destination. And what many lines come to. No file and no clock here.

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** @typedef {import("@endue-ai/owners/types.js").Owner} Owner */
/** @typedef {{ v: 1, minute: string, owner: Owner, address: string, ports: number[], bytesIn: number | null, bytesOut: number | null, connections: number }} Place */
/** @typedef {{ v: 1, minute: string, zone: "computer" | "network", connections: number }} Inside */
/** @typedef {Place | Inside} Line */

/**
 * A remote address with its ports, as one owner reached it. Bytes are null when the system counted
 * none of them; the times are of the first and the last minute, in milliseconds.
 * @typedef {{ id: string, owner: Owner, address: string, ports: number[], bytesIn: number | null,
 *   bytesOut: number | null, firstSeen: number, lastSeen: number }} Destination
 */

/** A time's minute, and a minute's hour, as the journal writes them: `2026-12-08T09:41Z`. */
export const minuteOf = (/** @type {number} */ at) => `${new Date(at).toISOString().slice(0, 16)}Z`;
export const hourOf = (/** @type {string} */ minute) => minute.slice(0, 13);
export const timeOf = (/** @type {string} */ hour) => Date.parse(`${hour}:00Z`);

/** What tells an owner of each kind from another of it. */
const TELLS = /** @type {Record<string, Array<keyof Owner>>} */ ({
  ...{ run: ["runId"], agent: ["program", "pid"], terminal: ["session"], container: ["container"] },
  ...{ app: ["name"], shell: ["terminal"], system: ["user"] },
});

/** What an owner's lines at one address have in common. */
export const placeOf = (/** @type {Owner} */ owner, /** @type {string} */ address) =>
  [owner.kind, ...(TELLS[owner.kind] ?? []).map((tell) => owner[tell] ?? ""), address].join(" ");

/** Two counts of bytes; what is not known adds nothing to what is. */
export const plus = (/** @type {number | null} */ a, /** @type {number | null} */ b) =>
  a === null || b === null ? (a ?? b) : a + b;

const isCount = (/** @type {unknown} */ value) => Number.isFinite(value) && Number(value) >= 0;
const isBytes = (/** @type {unknown} */ value) => value === null || isCount(value);

/** @param {any} line @returns {line is Line} */
function isLine(line) {
  if (line?.v !== 1 || !isCount(line.connections)) return false;
  if (typeof line.minute !== "string" || Number.isNaN(Date.parse(line.minute))) return false;
  if ("zone" in line) return line.zone === "computer" || line.zone === "network";
  if (typeof line.owner?.kind !== "string" || typeof line.address !== "string") return false;
  return Array.isArray(line.ports) && isBytes(line.bytesIn) && isBytes(line.bytesOut);
}

/** A file's lines. One that was cut, or that another version wrote, is skipped. */
export function parseLines(/** @type {string} */ text) {
  /** @type {Line[]} */
  const lines = [];
  for (const one of text.split("\n")) {
    try {
      const line = JSON.parse(one);
      if (isLine(line)) lines.push(line);
    } catch {}
  }
  return lines;
}

/**
 * What lines come to: their destinations, and the minutes something looked in.
 * @param {{ places: Map<string, Destination>, minutes: Set<number> }} [before] what is added to
 */
export function createTotals(before) {
  const places = new Map(before?.places);
  const minutes = new Set(before?.minutes);
  return {
    ...{ places, minutes },
    /** @param {Line} line */
    add(line) {
      const at = Date.parse(line.minute);
      minutes.add(at);
      if ("zone" in line) return;
      const { owner, address } = line;
      const id = placeOf(owner, address);
      const was = places.get(id);
      places.set(id, {
        ...{ id, owner, address },
        ports: [...new Set([...(was?.ports ?? []), ...line.ports])].sort((a, b) => a - b),
        bytesIn: was ? plus(was.bytesIn, line.bytesIn) : line.bytesIn,
        bytesOut: was ? plus(was.bytesOut, line.bytesOut) : line.bytesOut,
        firstSeen: Math.min(was?.firstSeen ?? at, at),
        lastSeen: Math.max(was?.lastSeen ?? at, at),
      });
    },
  };
}

/**
 * One minute while it goes on: what the looks in it saw, as lines. What was taken out of it is counted
 * once, so its lines may be taken more than once.
 * @param {string} minute
 */
export function createMinute(minute) {
  const empty = () => ({
    looks: 0,
    inside: { computer: 0, network: 0 },
    /** @type {Map<string, Place>} */
    places: new Map(),
  });
  /** The connections counted. @type {Set<string>} */
  const seen = new Set();
  let fresh = empty();

  /** What was seen since the lines were last taken out. @returns {Line[]} */
  function lines() {
    if (fresh.looks === 0) return [];
    const { computer, network } = fresh.inside;
    return [
      { v: 1, minute, zone: "computer", connections: computer },
      { v: 1, minute, zone: "network", connections: network },
      ...fresh.places.values(),
    ];
  }

  return {
    ...{ minute, lines },
    take() {
      const taken = lines();
      fresh = empty();
      return taken;
    },
    /** @param {import("./model.js").Look} look */
    add(look) {
      fresh.looks += 1;
      for (const one of look.all) {
        const counted = seen.has(one.id) ? 0 : 1;
        seen.add(one.id);
        if (one.zone !== "outside") {
          fresh.inside[one.zone] += counted;
          continue;
        }
        const id = placeOf(one.owner, one.remote);
        const place = fresh.places.get(id);
        const ports = place?.ports ?? [];
        fresh.places.set(id, {
          ...{ v: 1, minute, owner: one.owner, address: one.remote },
          ports: ports.includes(one.port) ? ports : [...ports, one.port].sort((a, b) => a - b),
          bytesIn: place ? plus(place.bytesIn, one.movedIn) : one.movedIn,
          bytesOut: place ? plus(place.bytesOut, one.movedOut) : one.movedOut,
          connections: (place?.connections ?? 0) + counted,
        });
      }
    },
  };
}
