// When Inside draws: a frame at a time while something moves (a pulse, the flow, the camera easing)
// or within a second of the person's last touch; one draw for a change that does not move (a new
// sample, the ring or the candidates under reduced motion); and nothing at all while the page is out
// of sight or nothing happens (ADR 0164). Time and frames are injected (ADR 0013).

/** After the last touch, frames go on this long. */
export const AWAKE_MS = 1000;

/**
 * @typedef {{
 *   clock: { now(): number },
 *   frame: (fn: () => void) => unknown,
 *   hidden: () => boolean,
 *   moving: () => boolean,
 *   draw: () => void,
 * }} Deps `moving` says whether the next frame would show something move.
 */

/** @param {Deps} deps */
export function createFrames({ clock, frame, hidden, moving, draw }) {
  let asked = false;
  let touched = Number.NEGATIVE_INFINITY;
  let closed = false;
  let stale = false;

  const awake = () => clock.now() - touched < AWAKE_MS || moving();

  function step() {
    asked = false;
    if (closed || hidden()) return;
    stale = false;
    draw();
    if (awake()) ask();
  }

  function ask() {
    if (asked || closed || hidden()) {
      if (hidden()) stale = true;
      return;
    }
    asked = true;
    frame(step);
  }

  return {
    /** The person touched the view: frames for a second (out of sight, one draw once back). */
    touch() {
      if (!hidden()) touched = clock.now();
      ask();
    },
    /** Something changed: one draw, and frames while it moves. */
    change: ask,
    /** The page came back in sight: what changed meanwhile is drawn once. */
    shown() {
      if (stale) ask();
    },
    close() {
      closed = true;
    },
    /** Whether a frame is asked for and not drawn yet. */
    get asked() {
      return asked;
    },
  };
}

/** @typedef {ReturnType<typeof createFrames>} Frames */
