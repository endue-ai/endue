// Where the Mac's windows are, kept and put back: a place is a window's app, title and frame. Putting
// back finds each kept window by its app and title, then by its app alone, front to back; a window
// already where it was is left as it is. Pure: the lists in, the moves out.
import { appKey } from "./windows.js";

/** How far, in points, a window may be from its place and count as there. */
const THERE = 1;

/**
 * @typedef {import("./windows.js").Card} Card
 * @typedef {import("./windows.js").Frame} Frame
 * @typedef {{ app: string, bundleId?: string, title: string, frame: Frame }} Place
 * @typedef {{ window: number, frame: Frame, place: Place, away: boolean }} Move
 */

/**
 * The places of the windows on screen, to keep.
 * @param {readonly Card[]} cards
 * @returns {Place[]}
 */
export const placesOf = (cards) =>
  cards
    .filter((card) => !card.away)
    .map((card) => ({
      app: card.app,
      ...(card.bundleId ? { bundleId: card.bundleId } : {}),
      title: card.title,
      frame: { ...card.bounds },
    }));

/** A kept value read back from the setting: a list of places, anything else none. */
export function readPlaces(/** @type {unknown} */ value) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (place) =>
      place &&
      typeof place.app === "string" &&
      typeof place.title === "string" &&
      place.frame &&
      ["x", "y", "width", "height"].every((side) => Number.isFinite(place.frame[side])),
  );
}

const near = (/** @type {Frame} */ a, /** @type {Frame} */ b) =>
  Math.abs(a.x - b.x) <= THERE &&
  Math.abs(a.y - b.y) <= THERE &&
  Math.abs(a.width - b.width) <= THERE &&
  Math.abs(a.height - b.height) <= THERE;

/**
 * What putting the kept places back takes: the windows to move, and the places no window is left
 * for (its app quit, its window closed).
 * @param {readonly Place[]} places
 * @param {readonly Card[]} cards
 * @returns {{ moves: Move[], missing: Place[] }}
 */
export function putBack(places, cards) {
  const used = new Set();
  /** @type {Array<{ place: Place, card?: Card }>} */
  const found = places.map((place) => ({ place }));
  const pick = (/** @type {(card: Card, place: Place) => boolean} */ fits) => {
    for (const entry of found) {
      if (entry.card) continue;
      const card = cards.find((c) => !used.has(c.id) && fits(c, entry.place));
      if (!card) continue;
      used.add(card.id);
      entry.card = card;
    }
  };
  const sameApp = (/** @type {Card} */ card, /** @type {Place} */ place) =>
    appKey(card) === appKey(place);
  pick((card, place) => sameApp(card, place) && card.title === place.title);
  pick(sameApp);
  /** @type {Move[]} */
  const moves = [];
  /** @type {Place[]} */
  const missing = [];
  for (const { place, card } of found) {
    if (!card) missing.push(place);
    else if (card.away || !near(card.bounds, place.frame))
      moves.push({ window: card.id, frame: place.frame, place, away: card.away });
  }
  return { moves, missing };
}
