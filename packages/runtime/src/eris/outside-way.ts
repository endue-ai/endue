/**
 * The desk's own part of a thread to a window outside the desk (ADR 0790, `outside-threads.ts`): it
 * runs straight from her toward the window the shell found, and the overlay over other apps goes on
 * along the same line from where it leaves the desk's window, to a rim just outside the frame.
 * Pure.
 */
import type { DeskState } from "../shell/state";
import type { Box } from "./errand-targets";
import type { Point } from "./errand-thread";

/** How far outside a window's frame its rim lies, in points, as on the desk (ADR 0760). */
export const RIM = 3;
/**
 * The page's part of a thread to a window outside the desk at `box`: straight from her to the point
 * of its rim nearest her, as the overlay draws on from where it leaves the page; none while she is
 * inside it.
 */
export function outsideWay(from: Point, box: Box): { from: Point; to: Point; bend: 0 } | undefined {
  const rim = { x: box.x - RIM, y: box.y - RIM, w: box.w + 2 * RIM, h: box.h + 2 * RIM };
  const to = {
    x: Math.min(rim.x + rim.w, Math.max(rim.x, from.x)),
    y: Math.min(rim.y + rim.h, Math.max(rim.y, from.y)),
  };
  if (to.x === from.x && to.y === from.y) return undefined;
  return { from, to, bend: 0 };
}

/** The windows outside the desk the shell found, by thread, in `host`'s coordinates. */
export function outsideBoxes(s: Pick<DeskState, "erisOutside">, host: Element): Map<string, Box> {
  const at = host.getBoundingClientRect();
  return new Map(
    s.erisOutside.map((e) => [e.id, { x: e.x - at.x, y: e.y - at.y, w: e.w, h: e.h }]),
  );
}
