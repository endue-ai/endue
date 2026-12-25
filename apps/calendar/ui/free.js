// The times an appointment is looked for in (ADR 0963), on the week and the day: each stretch the
// person is free as a dashed place in Eris's gold, the others fading once one is chosen, and the
// event made at that time coming in there. The desk says which (`endue.calendar.free`); nothing of it
// is an event, and nothing of it is kept.
import { timeArg } from "./agent.js";
import { HOUR } from "./ical/values.js";

/**
 * @typedef {import("./calendar/model.js").Occurrence} Occurrence
 * @typedef {{ start: number, end: number }} Slot wall times
 *
 * @typedef {object} FreeState what the week and the day draw of it
 * @property {Slot[]} slots
 * @property {Slot} [chosen]
 * @property {number} since how long the slots show, in milliseconds: a redraw goes on where it was
 * @property {number} [chosenSince] @property {number} [goneSince]
 *
 * @typedef {object} Free
 * @property {FreeState} [free]
 * @property {{ id: string, since: number }} [made] the event that just came in at the chosen time
 * @property {{ key: number, hour: number }} [reveal] the hour the days open at, once for each key
 */

/** The most stretches one question tells (specs/bridge/v0/friends.schema.json). */
const MOST = 31;
/** How long the slots take to go, and an event is new. */
export const GONE_MS = 400;
export const MADE_MS = 2000;
/** The days open this far above the first slot: what the person has before it shows too. */
const ABOVE = 2.5;

const same = (/** @type {Slot} */ a, /** @type {Slot} */ b) =>
  a.start === b.start && a.end === b.end;

/**
 * @param {object} host
 * @param {() => number} host.now
 * @param {() => import("./ical/zones.js").Zone} host.display
 * @param {() => void} host.changed
 */
export function createFree({ now, display, changed }) {
  /** @type {Slot[]} */
  let slots = [];
  /** @type {Slot | undefined} */
  let chosen;
  let shownAt = 0;
  let chosenAt = 0;
  /** @type {number | undefined} */
  let goneAt;
  /** @type {{ slot: Slot, before: Set<string>, made?: { id: string, at: number } } | undefined} */
  let awaited;
  /** @type {Free["reveal"]} */
  let reveal;
  /** @type {Array<Pick<Occurrence, "id" | "startWall" | "endWall">>} the last ones drawn */
  let drawn = [];

  const slotOf = (/** @type {unknown} */ value) => {
    const { start, end } = /** @type {{ start?: unknown, end?: unknown }} */ (value ?? {});
    const [from, to] = [timeArg(start, display()), timeArg(end, display())];
    if (!from || !to || to.wall <= from.wall)
      throw new Error("A free time has a start and, after it, an end.");
    return { start: from.wall, end: to.wall };
  };

  return {
    /** Mark these times and, with `chosen`, the one of them that is taken; none take them away. */
    command(/** @type {unknown} */ args) {
      const given = /** @type {{ times?: unknown, chosen?: unknown }} */ (args ?? {});
      if (!Array.isArray(given.times) || given.times.length > MOST)
        throw new Error(`Give times, ${MOST} at most.`);
      const next = given.times.map(slotOf);
      const at = now();
      if (next.length === 0) {
        if (slots.length > 0) goneAt ??= at;
      } else {
        const known =
          goneAt === undefined &&
          next.length === slots.length &&
          next.every((slot, i) => same(slot, /** @type {Slot} */ (slots[i])));
        if (!known) {
          slots = next;
          shownAt = at;
          chosen = undefined;
          awaited = undefined;
          const first = Math.min(...next.map((slot) => slot.start % (24 * HOUR)));
          reveal = { key: at, hour: Math.max(0, first / HOUR - ABOVE) };
        }
        goneAt = undefined;
        const one = given.chosen === undefined ? undefined : slotOf(given.chosen);
        if (one && !(chosen && same(chosen, one))) {
          chosenAt = at;
          const before = drawn.filter((o) => same({ start: o.startWall, end: o.endWall }, one));
          awaited = { slot: one, before: new Set(before.map((o) => o.id)) };
        }
        chosen = one;
      }
      changed();
      return null;
    },

    /** What to draw of it over `occurrences`. @returns {Free} */
    over(/** @type {typeof drawn} */ occurrences) {
      const at = now();
      drawn = occurrences;
      if (goneAt !== undefined && at - goneAt >= GONE_MS) {
        slots = [];
        chosen = undefined;
        goneAt = undefined;
      }
      if (awaited && !awaited.made) {
        const { slot, before } = awaited;
        const event = occurrences.find(
          (o) => !before.has(o.id) && same({ start: o.startWall, end: o.endWall }, slot),
        );
        if (event) awaited.made = { id: event.id, at };
      }
      const made = awaited?.made;
      return {
        ...(slots.length > 0
          ? {
              free: {
                slots,
                since: at - shownAt,
                ...(chosen ? { chosen, chosenSince: at - chosenAt } : {}),
                ...(goneAt === undefined ? {} : { goneSince: at - goneAt }),
              },
            }
          : {}),
        ...(made && at - made.at < MADE_MS ? { made: { id: made.id, since: at - made.at } } : {}),
        ...(reveal ? { reveal } : {}),
      };
    },
  };
}
