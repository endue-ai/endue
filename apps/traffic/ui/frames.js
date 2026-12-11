// When the globe draws: a frame when something changed or an animation runs, none at rest (ADR 0164)
// and none out of sight (ADR 0246). What changed while hidden is drawn once it shows again.

/**
 * @param {{
 *   frame: (draw: () => void) => unknown,
 *   hidden: () => boolean,
 *   draw: () => { animating: boolean },
 * }} deps `frame` asks for the next frame (requestAnimationFrame)
 */
export function createFrames({ frame, hidden, draw }) {
  let asked = false;
  let missed = false;

  function run() {
    asked = false;
    if (hidden()) {
      missed = true;
      return;
    }
    if (draw().animating) want();
  }

  function want() {
    if (hidden()) {
      missed = true;
      return;
    }
    if (asked) return;
    asked = true;
    frame(run);
  }

  return {
    want,
    /** The page shows again: draw what changed meanwhile. */
    shown() {
      if (missed && !hidden()) {
        missed = false;
        want();
      }
    },
  };
}
