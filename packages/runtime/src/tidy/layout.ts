/**
 * Where tidied windows go (ADR 0803): `n` windows in an area without overlap, the first one, the
 * window in use, largest and the others beside it. Two share the width six to four; up to four
 * stand as one large window with the rest stacked at its right; up to seven as one half with a
 * grid of two columns; more than that take equal cells, so none leaves the area. The gap is the
 * islands' (`islands/place.ts`). Pure.
 */
import { GAP, INSETS } from "../islands/place";
import type { Offset, Rect } from "../wm/types";

/** The share of the width the window in use takes beside one to three others. */
const LEAD = 0.6;

const whole = (r: Rect): Rect => ({
  x: Math.round(r.x),
  y: Math.round(r.y),
  w: Math.round(r.w),
  h: Math.round(r.h),
});

/** `n` cells of a grid `cols` wide that fills `area`, row by row. */
function grid(n: number, cols: number, area: Rect): Rect[] {
  const rows = Math.ceil(n / cols);
  const w = (area.w - GAP * (cols - 1)) / cols;
  const h = (area.h - GAP * (rows - 1)) / rows;
  return Array.from({ length: n }, (_, i) => ({
    x: area.x + (i % cols) * (w + GAP),
    y: area.y + Math.floor(i / cols) * (h + GAP),
    w,
    h,
  }));
}

/** Where `n` windows go in `area`, the window in use first. */
export function tidied(n: number, area: Rect): Rect[] {
  if (n <= 0) return [];
  if (n === 1) return [whole(area)];
  if (n >= 8) return grid(n, Math.ceil(Math.sqrt(n)), area).map(whole);
  const lead = Math.round((area.w - GAP) * (n <= 4 ? LEAD : 0.5));
  const rest: Rect = { x: area.x + lead + GAP, y: area.y, w: area.w - lead - GAP, h: area.h };
  return [{ x: area.x, y: area.y, w: lead, h: area.h }, ...grid(n - 1, n <= 4 ? 1 : 2, rest)].map(
    whole,
  );
}

/** The free area of a `screen` on the canvas at `pan` and `zoom`: what the person sees windows in. */
export function viewArea(screen: { w: number; h: number }, pan: Offset, zoom = 1): Rect {
  return {
    x: INSETS.left / zoom - pan.x,
    y: INSETS.top / zoom - pan.y,
    w: Math.max(0, screen.w - INSETS.left - INSETS.right) / zoom,
    h: Math.max(0, screen.h - INSETS.top - INSETS.bottom) / zoom,
  };
}

/** The part of the canvas a `screen` shows at `pan` and `zoom`. */
export const sight = (screen: { w: number; h: number }, pan: Offset, zoom = 1): Rect => ({
  x: -pan.x,
  y: -pan.y,
  w: screen.w / zoom,
  h: screen.h / zoom,
});

/** The area two rects share. */
export function shared(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Whether a third of `window` or more lies in `view`: the person sees it there. */
export const inSight = (window: Rect, view: Rect): boolean =>
  window.w > 0 && window.h > 0 && shared(window, view) * 3 >= window.w * window.h;
