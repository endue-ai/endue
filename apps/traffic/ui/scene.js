// The scene: what the globe shows, as plain data each way of drawing reads. An arc per owner and place
// from home, as wide as its rate on a logarithmic scale, with pulses the way more bytes go; a mark on
// the ring around the globe for each Unplaced one; a ring where a New one came. No DOM, no clock.
import { FADE_MS } from "./live.js";

/** The rate an arc of the least width stands for, in bytes a second. */
const FLOOR = 100;
/** What ten times the rate adds to an arc's width, in pixels. */
export const STEP = 0.75;
/** How much an arc whose connection is open but quiet still shows. */
export const QUIET = 0.35;

/** An arc's width for a rate: ten times the rate adds STEP, between 1 and 7 pixels. */
export const widthOf = (/** @type {number} */ rate) =>
  Math.min(7, 1 + STEP * Math.log10(Math.max(rate, FLOOR) / FLOOR));

/** How many times a second a pulse runs the arc: more with the rate. */
export const paceOf = (/** @type {number} */ rate) =>
  rate <= 0 ? 0 : Math.min(2, 0.12 + 0.12 * Math.log10(Math.max(rate, FLOOR) / FLOOR));

/** How many pulses an arc carries. */
export const pulsesOf = (/** @type {number} */ rate) =>
  rate <= 0 ? 0 : rate >= 1e5 ? 3 : rate >= 1e3 ? 2 : 1;

/** A stable angle for a mark on the ring of the Unplaced. */
export function angleOf(/** @type {string} */ id) {
  let hash = 2166136261;
  for (let at = 0; at < id.length; at++) hash = Math.imul(hash ^ id.charCodeAt(at), 16777619);
  return ((hash >>> 0) % 3600) / 10;
}

/**
 * @typedef {{ id: string, colour: number, letters: string, from: [number, number], to: [number, number],
 *   width: number, pace: number, direction: 1 | -1, pulses: number, alpha: number, chosen: boolean,
 *   lit: boolean, seed: number }} Arc
 * @typedef {{ id: string, colour: number, letters: string, angle: number, chosen: boolean, lit: boolean }} Mark
 * @typedef {{ id: string, age: number, at: [number, number] | null, angle: number }} Ring
 * @typedef {{ arcs: Arc[], marks: Mark[], rings: Ring[], home: { lon: number, lat: number, picked: boolean },
 *   pulses: number, animating: boolean, steps: number, key: string }} Scene
 */

/**
 * @param {{
 *   rows: import("./view.js").Row[],
 *   home: { lon: number, lat: number } | null,
 *   view: { lat: number },
 *   now: number,
 *   reduced: boolean,
 *   live: boolean,
 *   chosen: string | null,
 *   lit: string | null,
 *   rings: Array<{ id: string, age: number }>,
 *   letters: (owner: import("@endue-ai/owners/types.js").Owner) => string,
 * }} input `live` is false while a minute of the journal is shown
 * @returns {Scene}
 */
export function buildScene({ rows, home, view, now, reduced, live, chosen, lit, rings, letters }) {
  const from = /** @type {[number, number]} */ (
    home ? [home.lon, home.lat] : [0, view.lat >= 0 ? 90 : -90]
  );
  /** @type {Arc[]} */
  const arcs = [];
  /** @type {Mark[]} */
  const marks = [];
  let [pulses, steps, animating] = [0, 0, false];
  /** @type {Map<string, Ring["at"]>} */
  const spots = new Map();
  for (const row of rows) {
    steps += 1;
    const said = letters(row.owner);
    const [isChosen, isLit] = [row.id === chosen, row.id === lit];
    if (!row.point) {
      marks.push({
        id: row.id,
        colour: row.colour,
        letters: said,
        angle: angleOf(row.id),
        chosen: isChosen,
        lit: isLit,
      });
      continue;
    }
    const rate = row.rateIn + row.rateOut;
    const age = now - row.lastByte;
    // Live, an arc fades after its last byte, to nothing or to quiet while a connection stays open.
    const fading = live && age > 0 && age < FADE_MS;
    const faded = live ? 1 - (Math.min(age, FADE_MS) / FADE_MS) ** 2 : 1;
    const floor = row.open > 0 ? QUIET : 0;
    const alpha = reduced ? (live && age >= FADE_MS ? floor : 1) : Math.max(floor, faded);
    const count = reduced ? 0 : pulsesOf(rate);
    const to = /** @type {[number, number]} */ ([row.point.lon, row.point.lat]);
    spots.set(row.id, to);
    arcs.push({
      ...{ id: row.id, colour: row.colour, letters: said, from, to, width: widthOf(rate) },
      ...{ pace: paceOf(rate), direction: row.rateIn > row.rateOut ? -1 : 1, pulses: count, alpha },
      ...{ chosen: isChosen, lit: isLit, seed: angleOf(row.id) / 360 },
    });
    pulses += count;
    if (count > 0 || (fading && !reduced && alpha > floor)) animating = true;
  }
  const shown = new Set(rows.map(({ id }) => id));
  const ringed = rings.flatMap(({ id, age }) => {
    if (!shown.has(id)) return [];
    steps += 1;
    return [{ id, age: reduced ? 0 : age, at: spots.get(id) ?? null, angle: angleOf(id) }];
  });
  if (!reduced && ringed.length > 0) animating = true;
  const key = [
    from.join(),
    ...arcs.map(
      (a) =>
        `${a.id}|${a.width.toFixed(2)}|${a.direction}|${a.pulses}|${a.alpha.toFixed(2)}|${a.chosen}|${a.lit}|${a.to}`,
    ),
    ...marks.map((m) => `${m.id}|${m.chosen}|${m.lit}`),
    ...ringed.map((r) => r.id),
  ].join("\n");
  return {
    ...{ arcs, marks, rings: ringed, home: { lon: from[0], lat: from[1], picked: home !== null } },
    ...{ pulses, animating, steps, key },
  };
}
