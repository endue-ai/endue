// The window's one view of the destinations, live or at a minute of the journal: filtered, sorted, with
// what is New, what is chosen and each owner's colour. The list and the globe both show what it holds,
// so they hold the same set at every sample and every minute.
import { MINUTE, placeOf, plus } from "./journal-lines.js";
import { createLive } from "./live.js";
import { keyOf, pointOf } from "./outline.js";
import { seenKeyOf } from "./seen.js";

/** How long the ring of a New destination lasts. */
export const RING_MS = 1_600;

/**
 * One destination as the window shows it. Rates are bytes a second; totals are the journal's.
 * @typedef {{ id: string, owner: import("@endue-ai/owners/types.js").Owner, ownerKey: string,
 *   colour: number, address: string, name?: string, where: import("./places.js").Answer | undefined,
 *   point: import("./outline.js").Point | undefined, rateIn: number, rateOut: number,
 *   totalIn: number | null, totalOut: number | null, firstSeen: number, connections: number,
 *   open: number, ports: number[], processes: Array<{ pid: number | null, process: string,
 *   started?: string }>, lastByte: number, seenKey: string, isNew: boolean, learning?: boolean }} Row
 * @typedef {{ kind: "owner" | "run" | "country" | "city" | "place", value: string }} Filter
 */

/** Where a point is, as a click on it filters. */
export const spotOf = (/** @type {{ lon: number, lat: number }} */ { lon, lat }) =>
  `${lon.toFixed(2)},${lat.toFixed(2)}`;

/**
 * @param {{
 *   app: Pick<ReturnType<typeof import("./app.js").createTraffic>, "state" | "destinations" | "lines" | "on">,
 *   places: Pick<ReturnType<typeof import("./places.js").createPlaces>, "known" | "on">,
 *   clock: Pick<import("./sampler.js").Clock, "now">,
 *   seen: ReturnType<typeof import("./seen.js").createSeen>,
 *   outline: () => import("./outline.js").Outline,
 *   learning?: (owner: import("@endue-ai/owners/types.js").Owner) => boolean,
 * }} deps `learning` is whether an owner's usual set is still learning, while notices are on
 */
export function createView({ app, places, clock, seen, outline, learning = () => false }) {
  const live = createLive();
  const state = {
    /** The minute shown, or null for now. @type {number | null} */
    at: /** @type {number | null} */ (null),
    sort: /** @type {"rate" | "total" | "first"} */ ("rate"),
    group: /** @type {"owner" | "place"} */ ("owner"),
    /** @type {string | null} */
    selected: null,
    /** The row with the focus, whose arc is lit. @type {string | null} */
    lit: null,
    /** @type {Filter | null} */
    filter: null,
  };
  /** Each owner's place in the order they came, which gives its colour. @type {Map<string, number>} */
  const owners = new Map();
  /** The rings of New destinations, when each began. @type {Map<string, number>} */
  const rings = new Map();
  /** @type {Set<() => void>} */
  const heard = new Set();
  const tell = () => {
    for (const hear of heard) hear();
  };
  let clears = 0;

  /** Meet what is live: an owner's first time at a network gets a ring. */
  function meet() {
    const now = clock.now();
    for (const one of live.at(now)) {
      const where = places.known(one.address);
      if (where === undefined) continue;
      if (seen.meet(seenKeyOf(one.owner, one.address, where))) rings.set(one.id, now);
    }
  }

  app.on(() => {
    if (app.state.clears !== clears) {
      clears = app.state.clears;
      live.clear();
    }
    const look = app.state.look;
    if (look && live.take(look)) meet();
    tell();
  });
  places.on(() => {
    meet();
    tell();
  });
  void seen.load().then(() => {
    meet();
    tell();
  });

  /** The minute's lines, one row each per owner and destination. @param {number} minute */
  function ofMinute(minute) {
    /** @type {Map<string, any>} */
    const rows = new Map();
    for (const line of app.lines(minute, minute + MINUTE)) {
      const id = placeOf(line.owner, line.address);
      const was = rows.get(id);
      rows.set(id, {
        ...{ id, owner: line.owner, address: line.address, processes: [] },
        bytesIn: was ? plus(was.bytesIn, line.bytesIn) : line.bytesIn,
        bytesOut: was ? plus(was.bytesOut, line.bytesOut) : line.bytesOut,
        connections: (was?.connections ?? 0) + line.connections,
        ports: [...new Set([...(was?.ports ?? []), ...line.ports])].sort((a, b) => a - b),
      });
    }
    return [...rows.values()].map((one) => ({
      ...one,
      rateIn: (one.bytesIn ?? 0) / 60,
      rateOut: (one.bytesOut ?? 0) / 60,
      ...{ open: one.connections, firstSeen: minute, lastByte: minute },
    }));
  }

  /** @param {Row} row */
  function passes(row) {
    const { filter } = state;
    if (!filter) return true;
    const where = row.where && typeof row.where === "object" ? row.where : undefined;
    if (filter.kind === "owner") return row.owner.kind === filter.value;
    if (filter.kind === "run") return row.owner.runId === filter.value;
    if (filter.kind === "country") return where?.country === filter.value.toUpperCase();
    if (filter.kind === "city") return keyOf(where?.city ?? "") === keyOf(filter.value);
    return row.point !== undefined && spotOf(row.point) === filter.value;
  }

  const ORDER = {
    rate: (/** @type {Row} */ a, /** @type {Row} */ b) =>
      b.rateIn + b.rateOut - (a.rateIn + a.rateOut),
    total: (/** @type {Row} */ a, /** @type {Row} */ b) =>
      (b.totalIn ?? 0) + (b.totalOut ?? 0) - ((a.totalIn ?? 0) + (a.totalOut ?? 0)),
    first: (/** @type {Row} */ a, /** @type {Row} */ b) => b.firstSeen - a.firstSeen,
  };

  /** What the window shows now. @returns {Row[]} */
  function rows() {
    const totals = new Map(app.destinations().map((one) => [one.id, one]));
    const base = state.at === null ? live.at(clock.now()) : ofMinute(state.at);
    const shown = base.map((one) => {
      const where = places.known(one.address);
      const total = totals.get(one.id);
      const ownerKey = placeOf(one.owner, "");
      if (!owners.has(ownerKey)) owners.set(ownerKey, owners.size);
      const seenKey = seenKeyOf(one.owner, one.address, where);
      return /** @type {Row} */ ({
        ...{ id: one.id, owner: one.owner, ownerKey, colour: owners.get(ownerKey) ?? 0 },
        ...{ address: one.address, ...(one.name ? { name: one.name } : {}) },
        ...{ where, point: pointOf(outline(), where) },
        ...{ rateIn: one.rateIn, rateOut: one.rateOut },
        ...{ totalIn: total?.bytesIn ?? null, totalOut: total?.bytesOut ?? null },
        firstSeen: Math.min(one.firstSeen, total?.firstSeen ?? one.firstSeen),
        ...{ connections: one.open, open: one.open, ports: one.ports, processes: one.processes },
        ...{ lastByte: one.lastByte, seenKey, isNew: seen.isNew(seenKey) },
        learning: learning(one.owner),
      });
    });
    const order = ORDER[state.sort];
    return shown.filter(passes).sort((a, b) => order(a, b) || (a.id < b.id ? -1 : 1));
  }

  return {
    state,
    rows,
    /** Hear every change. @param {() => void} hear */
    on: (hear) => heard.add(hear),
    /** Change what is shown. @param {Partial<typeof state>} change */
    set(change) {
      Object.assign(state, change);
      tell();
    },
    /** Filter to this, or stop when it is the filter already. @param {Filter | null} filter */
    filterTo(filter) {
      const same =
        filter && state.filter?.kind === filter.kind && state.filter.value === filter.value;
      state.filter = same ? null : filter;
      tell();
    },
    /** A row's detail was opened: it is chosen, and New no more. @param {Row} row */
    open(row) {
      seen.open(row.seenKey);
      state.selected = row.id;
      tell();
    },
    /** The rings that still show, with how far each is (0 to 1). */
    rings() {
      const now = clock.now();
      for (const [id, born] of rings) if (now - born >= RING_MS) rings.delete(id);
      return [...rings].map(([id, born]) => ({ id, age: (now - born) / RING_MS }));
    },
    /** When what is shown next changes without a look: a ring ends or a quiet one goes. */
    next() {
      const now = clock.now();
      const ends = [...rings.values()].map((born) => born + RING_MS);
      const gone = state.at === null ? live.nextGone(now) : undefined;
      const all = [...ends, ...(gone === undefined ? [] : [gone])].filter((at) => at > now);
      return all.length > 0 ? Math.min(...all) : undefined;
    },
  };
}

/** @typedef {ReturnType<typeof createView>} View */
