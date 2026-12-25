// The replay's time line (ADR 0831): each frame held for its moment's time (the picture before a
// step, then after it), so a step plays about two seconds at 1×, as the saved video does. Pure:
// the page asks it where the playhead is, which frame shows, where each step starts, and what the
// time says.

/** How long a frame shows at 1×, in milliseconds, by when it was taken. */
export const HOLD = { before: 800, after: 1200 };
/** The speeds the person picks from. */
export const SPEEDS = [1, 2, 4];

/**
 * @typedef {{ n: number, step: number, when: "before" | "after", width: number, height: number,
 *   mark?: { x: number, y: number, width: number, height: number },
 *   masks: Array<{ x: number, y: number, width: number, height: number }> }} Frame
 * @typedef {{ frame: Frame, start: number, end: number }} Slot
 */

/**
 * Each frame's place on the time line, in milliseconds at 1×.
 * @param {Frame[]} frames
 * @returns {Slot[]}
 */
export function timeline(frames) {
  let at = 0;
  return frames.map((frame) => {
    const start = at;
    at += HOLD[frame.when] ?? HOLD.after;
    return { frame, start, end: at };
  });
}

/** How long the replay plays at 1×. @param {Slot[]} line */
export const lengthOf = (line) => line.at(-1)?.end ?? 0;

/**
 * The slot that shows at `t` ms; the last one at or past the end.
 * @param {Slot[]} line
 * @param {number} t
 */
export function slotAt(line, t) {
  return line.find((slot) => t < slot.end) ?? line.at(-1);
}

/**
 * Where step `step` starts, in ms; the end when it has no frame.
 * @param {Slot[]} line
 * @param {number} step
 */
export function stepStart(line, step) {
  return line.find((slot) => slot.frame.step === step)?.start ?? lengthOf(line);
}

/**
 * Where each step starts on a bar `width` wide: its tick's left edge.
 * @param {Slot[]} line
 * @param {number[]} steps
 */
export function ticks(line, steps) {
  const length = lengthOf(line) || 1;
  return steps.map((step) => ({ step, at: stepStart(line, step) / length }));
}

/**
 * A playhead that moves with the clock at a speed: `now` ms on the page's clock.
 * @param {() => number} now
 */
export function playhead(now) {
  let speed = 1;
  let base = 0;
  /** @type {number | null} */
  let since = null;
  const at = () => (since === null ? base : base + (now() - since) * speed);
  return {
    at,
    playing: () => since !== null,
    play() {
      if (since === null) since = now();
    },
    pause() {
      base = at();
      since = null;
    },
    /** @param {number} t */
    seek(t) {
      base = Math.max(0, t);
      if (since !== null) since = now();
    },
    /** @param {number} next */
    speed(next) {
      base = at();
      if (since !== null) since = now();
      speed = next;
    },
    get rate() {
      return speed;
    },
  };
}

/** Seconds with one decimal, as the time line says them. @param {number} ms */
export const secondsOf = (ms) => (Math.round(ms / 100) / 10).toFixed(1);
