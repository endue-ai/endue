// Motion on the injected clock (ADR 0013): a ring's arc and a bar ease to a new value over the
// theme's base motion; under reduced motion that is 0 and the value is there at once. The countdowns
// are drawn again once a minute, and once a second in the last five minutes of one; never while
// the window is out of sight. Nothing here asks the core.
import { LAST_MS } from "./words.js";

/**
 * @typedef {{ now(): number, setTimeout(fn: () => void, ms: number): any, clearTimeout(id: any): void }} Clock
 * @typedef {{ request(fn: () => void): any, cancel(id: any): void }} Frames
 */

const ease = (/** @type {number} */ part) => 1 - (1 - part) ** 3;

/**
 * @param {{ clock: Clock, frames: Frames, ms: () => number }} deps `ms` is the motion's length now
 */
export function createMotion({ clock, frames, ms }) {
  /** @type {Map<string, { from: number, to: number, began: number, paint: (value: number) => void }>} */
  const moving = new Map();
  /** What each key shows now. @type {Map<string, number>} */
  const shown = new Map();
  /** @type {any} */
  let frame;

  function tick() {
    frame = undefined;
    const length = ms();
    for (const [key, one] of moving) {
      const part = length > 0 ? Math.min(1, (clock.now() - one.began) / length) : 1;
      const value = one.from + (one.to - one.from) * ease(part);
      shown.set(key, value);
      one.paint(value);
      if (part >= 1) moving.delete(key);
    }
    if (moving.size > 0) frame = frames.request(tick);
  }

  return {
    /**
     * Move what `key` shows to `to`, painting each step; from where it is, or at once the first time.
     * @param {string} key
     * @param {number} to
     * @param {(value: number) => void} paint
     */
    to(key, to, paint) {
      const from = shown.get(key);
      if (from === undefined || ms() <= 0 || from === to) {
        moving.delete(key);
        shown.set(key, to);
        paint(to);
        return;
      }
      paint(from);
      moving.set(key, { from, to, began: clock.now(), paint });
      frame ??= frames.request(tick);
    },
    /** What `key` shows now. @param {string} key */
    at: (key) => shown.get(key),
    stop() {
      if (frame !== undefined) frames.cancel(frame);
      frame = undefined;
      moving.clear();
    },
  };
}

/**
 * When a countdown next changes: on the minute, or on the second in its last five minutes.
 * @param {number} left
 */
export function nextChange(left) {
  if (left <= 0) return undefined;
  if (left <= LAST_MS) return left % 1000 || 1000;
  const toMinute = left % 60_000 || 60_000;
  // Crossing into the last five minutes is a change too.
  return Math.min(toMinute, left - LAST_MS || 60_000);
}

/**
 * Draws the countdowns again when one changes, while the window shows.
 * @param {{
 *   clock: Clock,
 *   page: { hidden(): boolean, onChange(fn: () => void): () => void },
 *   resets: () => number[],
 *   paint: () => void,
 * }} deps `resets` are the reset times shown now
 */
export function createCountdown({ clock, page, resets, paint }) {
  /** @type {any} */
  let timer;
  const stop = () => {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
  };
  function plan() {
    stop();
    if (page.hidden()) return;
    const now = clock.now();
    const waits = resets()
      .map((at) => nextChange(at - now))
      .filter((wait) => wait !== undefined);
    if (waits.length === 0) return;
    timer = clock.setTimeout(
      () => {
        timer = undefined;
        paint();
        plan();
      },
      Math.min(...waits),
    );
  }
  const off = page.onChange(() => {
    if (!page.hidden()) paint();
    plan();
  });
  return {
    plan,
    close() {
      stop();
      off();
    },
  };
}
