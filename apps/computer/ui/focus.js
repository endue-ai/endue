// Where in another app's window her computer tools read or acted (ADR 0792): the frames of the
// elements she found, pointed at, pressed or typed in, as regions of the OS window that holds them,
// in points from its top left corner, beside the number the OS gives that window; and the element's
// name as the answer's line. The desk ticks that window's margin from outside it, as it does a desk
// window's (ADR 0760). A focus never costs the answer: when no window holds the element, or the
// windows cannot be read, the answer goes alone.
import { answerWith } from "@endue-ai/app-sdk";

/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** @typedef {(method: string, params?: Record<string, unknown>) => Promise<any>} See */

/** The most regions one answer marks (`CmdFocus`). */
const MOST = 8;
/** A click at a point marks a box this many points wide round it. */
const SPOT = 12;

/** A box `SPOT` points wide round point `at`. */
export const spotAt = (/** @type {{ x: number, y: number }} */ at) => ({
  x: at.x - SPOT / 2,
  y: at.y - SPOT / 2,
  width: SPOT,
  height: SPOT,
});

const holds = (/** @type {Rect} */ b, /** @type {number} */ x, /** @type {number} */ y) =>
  x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;

/**
 * The window nearest the front, of app `pid` when it is known, that holds the middle of `frame`:
 * `windows` come front to back, as computer.windows lists them; only ordinary windows on screen.
 * @param {any[]} windows
 * @param {Rect} frame
 * @param {number} [pid]
 */
export function windowAt(windows, frame, pid) {
  const x = frame.x + frame.width / 2;
  const y = frame.y + frame.height / 2;
  return windows.find(
    (w) =>
      w.layer === 0 &&
      w.onScreen !== false &&
      (pid === undefined || w.pid === pid) &&
      holds(w.bounds, x, y),
  );
}

/**
 * `frames` as regions of the window at `bounds`: each cut to the window, measured from its top
 * left corner; the first eight that show.
 * @param {Rect} bounds
 * @param {Rect[]} frames
 * @param {"read" | "write"} kind
 */
export function regionsIn(bounds, frames, kind) {
  return frames
    .flatMap((f) => {
      const left = Math.max(f.x, bounds.x);
      const top = Math.max(f.y, bounds.y);
      const right = Math.min(f.x + f.width, bounds.x + bounds.width);
      const bottom = Math.min(f.y + f.height, bounds.y + bounds.height);
      if (right <= left || bottom <= top) return [];
      return [
        { x: left - bounds.x, y: top - bounds.y, width: right - left, height: bottom - top, kind },
      ];
    })
    .slice(0, MOST);
}

/** What an answer's line calls an element: its title or description, never its value. */
export const nameOf = (/** @type {any} */ element) =>
  [element?.title, element?.description].find((t) => typeof t === "string" && t.trim());

/**
 * `result` answered with where `frames` lie in the window of `pid` that holds the first, and with
 * `gist`; only the gist, or `result` alone, when no window holds them or the windows can't be read.
 * @param {See} see
 * @param {unknown} result
 * @param {{ frames: Rect[], kind: "read" | "write", pid?: number, gist?: string }} shown
 */
export async function shownIn(see, result, { frames, kind, pid, gist }) {
  const line = gist ? { gist } : {};
  const first = frames[0];
  let focus;
  if (first) {
    try {
      const { windows } = await see("computer.windows", {});
      const window = windowAt(windows, first, pid);
      const regions = window ? regionsIn(window.bounds, frames, kind) : [];
      if (regions.length) focus = { window: window.id, regions };
    } catch {
      // The answer goes without its place.
    }
  }
  if (!focus && !gist) return result;
  return answerWith(result, { ...(focus ? { focus } : {}), ...line });
}
