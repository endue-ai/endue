// What she is shown, and where on it (ADR 0898). Every picture has a number, and a place on one is
// told and asked for from 0 to 1000 across and down it: the brain never works out screen points,
// this does, from the area the picture shows. A place is on the newest picture unless it says which.

/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** @typedef {{ bounds: Rect, target?: object }} Shown what a picture shows, and how to take it again */

/** How far a picture reaches, across and down. */
const SIDE = 1000;
/** The most pictures a request may still name. */
const KEPT = 12;

const NUMBERS = "x and y are from 0 to 1000 across and down the picture";

/**
 * The pictures of one request. `next` gives each its number, one row of them for the whole app, so
 * an old one is never taken for a new one.
 * @param {() => number} next
 * @param {() => Promise<Rect>} main the main display's area: what a place is on before any picture
 * @param {Iterable<[number, Shown]>} [before] the pictures the asker was shown last
 */
export function createPictures(next, main, before = []) {
  /** @type {Map<number, Shown>} */
  const shown = new Map(before);
  let newest = Math.max(0, ...shown.keys());

  /** @param {unknown} which @returns {Promise<Shown>} */
  const pictured = async (which) => {
    if (which === undefined && !newest) return { bounds: await main() };
    const found = shown.get(which === undefined ? newest : Number(which));
    if (!found) throw new Error(`Picture ${which} is not one you were shown lately. Look again.`);
    return found;
  };

  /** One side of a place, as a number on the picture. */
  const side = (/** @type {unknown} */ raw) => {
    const at = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
    if (typeof at !== "number" || !Number.isFinite(at) || at < 0 || at > SIDE)
      throw new Error(`${NUMBERS}, or give an element from look or find.`);
    return at;
  };

  return {
    /** The pictures so far, for the request that comes after this one. */
    kept: () => shown.entries(),
    /** The newest one's number, 0 before any. */
    newest: () => newest,
    pictured,

    /** A picture was shown: its number. @param {Shown} picture */
    add(picture) {
      newest = next();
      shown.set(newest, picture);
      for (const old of shown.keys()) if (shown.size > KEPT) shown.delete(old);
      return newest;
    },

    /**
     * The point of the screen at a place on a picture. The far edges are still inside it.
     * @param {any} raw `{ x, y }`
     * @param {unknown} [which]
     * @returns {Promise<Point>}
     */
    async point(raw, which = raw?.picture) {
      const [x, y] = [side(raw?.x), side(raw?.y)];
      const { bounds } = await pictured(which);
      const inside = (/** @type {number} */ at, /** @type {number} */ length) =>
        Math.min((at / SIDE) * length, Math.max(0, length - 0.5));
      return {
        x: round(bounds.x + inside(x, bounds.width)),
        y: round(bounds.y + inside(y, bounds.height)),
      };
    },

    /**
     * The part of the screen a part of a picture shows.
     * @param {any} raw `{ x, y, width, height }`, its top left corner and its size
     * @param {unknown} [which]
     * @returns {Promise<Rect>}
     */
    async part(raw, which = raw?.picture) {
      const [x, y, width, height] = [raw?.x, raw?.y, raw?.width, raw?.height].map(side);
      if (!(width > 0 && height > 0))
        throw new Error(`A part is { x, y, width, height } with an area: ${NUMBERS}.`);
      const { bounds } = await pictured(which);
      return {
        x: round(bounds.x + (x / SIDE) * bounds.width),
        y: round(bounds.y + (y / SIDE) * bounds.height),
        width: round((Math.min(width, SIDE - x) / SIDE) * bounds.width),
        height: round((Math.min(height, SIDE - y) / SIDE) * bounds.height),
      };
    },

    /** Where the middle of a frame is on the newest picture; undefined for one it does not show. */
    async places() {
      const { bounds } = await pictured(undefined);
      // On a large display one of the thousand steps is several points: a tenth keeps a small
      // button's middle inside it.
      const fine = Math.max(bounds.width, bounds.height) > 2 * SIDE ? 10 : 1;
      return (/** @type {Rect | undefined} */ frame) => {
        const middle = frame && centre(frame);
        if (!middle || !holds(bounds, middle)) return undefined;
        const on = (
          /** @type {number} */ at,
          /** @type {number} */ from,
          /** @type {number} */ of,
        ) => Math.round(((at - from) / of) * SIDE * fine) / fine;
        return {
          x: on(middle.x, bounds.x, bounds.width),
          y: on(middle.y, bounds.y, bounds.height),
        };
      };
    },
  };
}

/** @typedef {ReturnType<typeof createPictures>} Pictures */

const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;

/** The middle of a frame. @param {Rect} frame @returns {Point} */
export const centre = (frame) => ({
  x: frame.x + frame.width / 2,
  y: frame.y + frame.height / 2,
});

/** Whether a point is inside a frame. @param {Rect} frame @param {Point} at */
export const holds = (frame, at) =>
  at.x >= frame.x &&
  at.x < frame.x + frame.width &&
  at.y >= frame.y &&
  at.y < frame.y + frame.height;
