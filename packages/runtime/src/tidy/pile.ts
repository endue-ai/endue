/**
 * When the windows pile up (ADR 0814): a window is hidden when the windows drawn over it cover most
 * of it, and three or more hidden at once are a pile the desk offers to lay out. Read on the screen
 * as the window manager draws the desktop in front (`front`: each window's rect and stacking level).
 * Pure.
 */
import type { Rect, Shown } from "../wm/types";

/** The share of a window those over it must cover for it to count as hidden. */
export const HIDDEN = 0.6;
/** How many hidden windows make a pile. */
export const PILE = 3;
/** The points across each side of a window that the share is read at. */
const STEPS = 12;

const inside = (x: number, y: number, r: Rect) =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** The share of `window` that `over` cover together, overlaps between them counted once. */
export function hiddenShare(window: Rect, over: readonly Rect[]): number {
  if (window.w <= 0 || window.h <= 0 || over.length === 0) return 0;
  let hit = 0;
  for (let i = 0; i < STEPS; i++) {
    for (let j = 0; j < STEPS; j++) {
      const x = window.x + ((i + 0.5) * window.w) / STEPS;
      const y = window.y + ((j + 0.5) * window.h) / STEPS;
      if (over.some((r) => inside(x, y, r))) hit++;
    }
  }
  return hit / (STEPS * STEPS);
}

/** The windows of `ids` that those drawn over them hide, back to front. */
export function hiddenOf(front: readonly Shown[], ids: ReadonlySet<string>): string[] {
  const drawn = front.filter((w) => ids.has(w.id)).sort((a, b) => a.z - b.z);
  return drawn
    .filter(
      (w, i) =>
        hiddenShare(
          w.rect,
          drawn.slice(i + 1).map((o) => o.rect),
        ) >= HIDDEN,
    )
    .map((w) => w.id);
}
