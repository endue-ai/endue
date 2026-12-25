// The radar's motion: after each sample the marks ease to where they belong, the sweep turns once and
// a ring goes out around each listener that came. Then nothing is drawn until the next. Without
// motion every sample is one drawing.

/** @typedef {import("./radar.js").Layout} Layout */
/** @typedef {{ request(fn: () => void): number, cancel(id: number): void }} Frames */

const ease = (/** @type {number} */ part) => 1 - (1 - part) ** 3;

/**
 * @param {{
 *   clock: { now(): number },
 *   frames: Frames,
 *   slow: () => number,
 *   draw: () => void,
 * }} deps `slow` is the theme's slow motion in milliseconds, 0 for none
 */
export function createMotion({ clock, frames, slow, draw }) {
  /** @type {Layout | undefined} */
  let layout;
  /** Where the marks came from. @type {Map<string, { x: number, y: number }>} */
  let from = new Map();
  /** @type {Set<string>} */
  let arrived = new Set();
  let began = 0;
  let length = 0;
  /** @type {number | undefined} */
  let frame;

  /** How much of the motion is over. */
  const part = () => (length > 0 ? Math.min(1, (clock.now() - began) / length) : 1);

  function tick() {
    frame = undefined;
    // Asked before the drawing: the turn may run out during it, and the end has to be drawn too.
    const over = part() >= 1;
    draw();
    if (!over) frame = frames.request(tick);
  }

  /** The marks as they are now, on their way. */
  function marks() {
    // The marks are there in a third of the time the sweep takes.
    const near = ease(Math.min(1, part() * 3));
    return (layout?.marks ?? []).map((mark) => {
      const old = from.get(mark.id) ?? mark;
      const x = old.x + (mark.x - old.x) * near;
      return { ...mark, x, y: old.y + (mark.y - old.y) * near };
    });
  }

  const motion = {
    /** A new sample's layout. @param {Layout} next @param {Set<string>} [came] */
    sample(next, came = new Set()) {
      // What was drawn for another size of the field is nowhere to come from.
      const same = layout && layout.width === next.width && layout.height === next.height;
      from = new Map(same ? marks().map(({ id, x, y }) => [id, { x, y }]) : []);
      [layout, arrived, began, length] = [next, came, clock.now(), slow() * 3];
      if (length === 0) motion.stop();
      else frame ??= frames.request(tick);
      if (length === 0) draw();
    },
    /** The same sample laid out anew: the marks are where they belong at once. @param {Layout} next */
    place(next) {
      layout = next;
      from = new Map();
      if (frame === undefined) draw();
    },
    /** What there is to draw now. */
    scene() {
      const over = part();
      const now = marks();
      return {
        ...{ layout, marks: now, sweep: over < 1 ? over * 2 * Math.PI - Math.PI / 2 : null },
        rings:
          over < 1 ? now.filter(({ id }) => arrived.has(id)).map((one) => ({ ...one, over })) : [],
      };
    },
    /** There is nothing to show. */
    clear() {
      motion.stop();
      layout = undefined;
    },
    /** Out of sight: what moves is where it belongs. */
    stop() {
      if (frame !== undefined) frames.cancel(frame);
      frame = undefined;
      length = 0;
    },
  };
  return motion;
}
