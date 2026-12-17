/**
 * Where an island lies and where its windows go (ADR 0800). The islands stand in a row on the
 * canvas beside the view the person works in: the first one screen to its right, each next a
 * screen further, so nothing of her work opens over the person's windows. An island is as large
 * as the free area of the app (between the side bars, under the top bars, above the dock: desk-wm
 * `geometry.rs`), with its card's column at the left and its windows beside it, laid out without
 * overlap: one large, two side by side, three as one large and two stacked, then a grid. The
 * first rect is the largest: the window that waits for the person takes it. Pure.
 */
import type { Offset, Rect } from "../wm/types";
import type { Place } from "./types";

/** How far the free area keeps from the app's edges (desk-wm `BAR_EDGE` + `BAR_CLEAR`, `SAFE.top`, `DOCK_BAND`). */
export const INSETS = { left: 76, right: 76, top: 72, bottom: 112 } as const;
/** The card's column at an island's left. */
export const CARD = 240;
/** Between the card, the windows and the island's edge. */
export const GAP = 12;
/** Between one island and the next, past a screen's width. */
export const BETWEEN = 160;
/** The smallest a window is laid out (above desk-wm's own smallest, so a title and a page fit). */
export const LEAST = { w: 320, h: 220 } as const;
/** The largest a lone window is laid out: the page an app opens with (desk-wm `PAGE`). */
export const PAGE = { w: 960, h: 640 } as const;

export interface Screen {
  w: number;
  h: number;
}

/** The free area of a `screen` at `pan`, on the canvas: what an island beside it is as large as. */
export function freeArea(screen: Screen, pan: Offset): Rect {
  return {
    x: INSETS.left - pan.x,
    y: INSETS.top - pan.y,
    w: Math.max(CARD + LEAST.w + 3 * GAP, screen.w - INSETS.left - INSETS.right),
    h: Math.max(LEAST.h + 2 * GAP, screen.h - INSETS.top - INSETS.bottom),
  };
}

/** The region of the island in `slot` (from 1) beside `base` on a `screen`. */
export function regionOf(slot: number, base: Rect, screen: Screen): Place {
  return { ...base, x: base.x + slot * (screen.w + BETWEEN), slot };
}

/** The smallest slot, from 1, none of `places` holds. */
export function freeSlot(places: Iterable<Place>): number {
  const taken = new Set([...places].map((p) => p.slot));
  let slot = 1;
  while (taken.has(slot)) slot++;
  return slot;
}

/** The pan that brings `place` into the free area of the app. */
export const panFor = (place: Rect): Offset => ({
  x: INSETS.left - place.x,
  y: INSETS.top - place.y,
});

/** Where a rect of the canvas is drawn at `pan` and `zoom` (ADR 0550: zoomed about the origin). */
export const seen = (r: Rect, pan: Offset, zoom: number): Rect => ({
  x: (r.x + pan.x) * zoom,
  y: (r.y + pan.y) * zoom,
  w: r.w * zoom,
  h: r.h * zoom,
});

/** Whether more than half of `place` is on a `screen` at `pan` and `zoom`: the person is at it. */
export function inSight(place: Rect, pan: Offset, zoom: number, screen: Screen): boolean {
  const r = seen(place, pan, zoom);
  const w = Math.min(r.x + r.w, screen.w) - Math.max(r.x, 0);
  const h = Math.min(r.y + r.h, screen.h) - Math.max(r.y, 0);
  return w > 0 && h > 0 && w * h > (r.w * r.h) / 2;
}

/** Where an island's windows go: its region less the card's column. */
export const windowArea = (place: Rect): Rect => ({
  x: place.x + CARD + 2 * GAP,
  y: place.y + GAP,
  w: place.w - CARD - 3 * GAP,
  h: place.h - 2 * GAP,
});

const whole = (r: Rect): Rect => ({
  x: Math.round(r.x),
  y: Math.round(r.y),
  w: Math.round(r.w),
  h: Math.round(r.h),
});

/** `n` cells of a grid `cols` wide in `area`, row by row, none smaller than `LEAST`. */
function grid(n: number, cols: number, area: Rect): Rect[] {
  const rows = Math.ceil(n / cols);
  const w = Math.max(LEAST.w, (area.w - GAP * (cols - 1)) / cols);
  const h = Math.max(LEAST.h, (area.h - GAP * (rows - 1)) / rows);
  return Array.from({ length: n }, (_, i) => ({
    x: area.x + (i % cols) * (w + GAP),
    y: area.y + Math.floor(i / cols) * (h + GAP),
    w,
    h,
  }));
}

/** Where `n` windows go in `area`, the largest first; a grid that outgrows the area grows down. */
export function layout(n: number, area: Rect): Rect[] {
  if (n <= 0) return [];
  if (n === 1)
    return [whole({ ...area, w: Math.min(PAGE.w, area.w), h: Math.min(PAGE.h, area.h) })];
  if (n === 2) return grid(2, 2, area).map(whole);
  if (n === 3) {
    const big = Math.max(LEAST.w, Math.round((area.w - GAP) * 0.6));
    const side = Math.max(LEAST.w, area.w - GAP - big);
    const h = Math.max(LEAST.h, (area.h - GAP) / 2);
    return [
      { x: area.x, y: area.y, w: big, h: area.h },
      { x: area.x + big + GAP, y: area.y, w: side, h },
      { x: area.x + big + GAP, y: area.y + h + GAP, w: side, h },
    ].map(whole);
  }
  return grid(n, n === 4 ? 2 : 3, area).map(whole);
}

/** Whether two rects are the same place, to the pixel the window manager keeps. */
export const sameRect = (a: Rect, b: Rect): boolean =>
  Math.abs(a.x - b.x) < 1 &&
  Math.abs(a.y - b.y) < 1 &&
  Math.abs(a.w - b.w) < 1 &&
  Math.abs(a.h - b.h) < 1;
