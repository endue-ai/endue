// How a number gets to its new value: over the desk's motion token, a frame at a time, or at once
// with no frame asked for under reduced motion. This motion is the reading's own, not decoration
// (ADR 0413).
import { CLOCK } from "./reading.js";

/**
 * @param {{
 *   clock?: Pick<import("./reading.js").Clock, "now">,
 *   root?: HTMLElement,
 *   frame?: (draw: () => void) => unknown,
 * }} [options]
 */
export function createMotion(options = {}) {
  const { clock = CLOCK, root = document.documentElement } = options;
  const frame = options.frame ?? ((draw) => requestAnimationFrame(draw));

  // The SDK says it on the page; without it the browser does.
  const reduced = () =>
    root.dataset.motion
      ? root.dataset.motion === "reduce"
      : globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

  function duration() {
    const token = getComputedStyle(root).getPropertyValue("--desk-motion-base").trim();
    const ms = Number.parseFloat(token) * (token.endsWith("ms") ? 1 : 1000);
    return reduced() || !(ms > 0) ? 0 : ms;
  }

  return {
    /**
     * Draw the way from one number to another; what it answers stops it.
     * @param {number} from @param {number} to @param {(value: number) => void} draw
     * @returns {() => void}
     */
    run(from, to, draw) {
      const took = duration();
      if (!took || from === to) {
        draw(to);
        return () => {};
      }
      const started = clock.now();
      let stopped = false;
      const step = () => {
        if (stopped) return;
        const part = reduced() ? 1 : Math.min(1, (clock.now() - started) / took);
        draw(part === 1 ? to : to - (to - from) * (1 - part) ** 5);
        if (part < 1) frame(step);
      };
      frame(step);
      return () => {
        stopped = true;
      };
    },
  };
}

/** @typedef {ReturnType<typeof createMotion>} Motion */
