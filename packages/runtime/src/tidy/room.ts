/**
 * Room for a window beside the one it covers (ADR 0803). The area around the covered window is
 * four strips: right of it, left of it, below and above. The window goes into the strip where it
 * covers the least of the other windows, then where it keeps the most of its size, then in that
 * order; it shrinks to the strip when it has to, never under `LEAST`, and lies against the covered
 * window, level with its top or its left edge. No strip that large: no room, and the window
 * stays. Pure.
 */
import { GAP } from "../islands/place";
import type { Rect } from "../wm/types";
import { shared } from "./layout";

/** The share of a window another has to hide to cover it. */
export const COVERS = 0.15;
/** The smallest a window is made to fit beside another. */
export const LEAST = { w: 400, h: 300 } as const;

/** Whether `top` hides enough of `under` to be in its way. */
export const covers = (top: Rect, under: Rect): boolean =>
  under.w > 0 && under.h > 0 && shared(top, under) > under.w * under.h * COVERS;

const clamp = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), Math.max(min, max));

/** Where `window` goes in `area` so it does not cover `under`; undefined when nothing is free. */
export function roomFor(
  window: Rect,
  under: Rect,
  others: readonly Rect[],
  area: Rect,
): Rect | undefined {
  const right = area.x + area.w;
  const bottom = area.y + area.h;
  const least = { w: Math.min(LEAST.w, window.w), h: Math.min(LEAST.h, window.h) };
  /** A strip of the area, and the edge of it that lies against the covered window. */
  const strips: { strip: Rect; side: "right" | "left" | "below" | "above" }[] = [
    {
      side: "right",
      strip: {
        x: under.x + under.w + GAP,
        y: area.y,
        w: right - under.x - under.w - GAP,
        h: area.h,
      },
    },
    { side: "left", strip: { x: area.x, y: area.y, w: under.x - GAP - area.x, h: area.h } },
    {
      side: "below",
      strip: {
        x: area.x,
        y: under.y + under.h + GAP,
        w: area.w,
        h: bottom - under.y - under.h - GAP,
      },
    },
    { side: "above", strip: { x: area.x, y: area.y, w: area.w, h: under.y - GAP - area.y } },
  ];
  let best: { to: Rect; over: number; lost: number } | undefined;
  for (const { strip, side } of strips) {
    if (strip.w < least.w || strip.h < least.h) continue;
    const w = Math.min(window.w, strip.w);
    const h = Math.min(window.h, strip.h);
    const across = clamp(under.x, strip.x, strip.x + strip.w - w);
    const down = clamp(under.y, strip.y, strip.y + strip.h - h);
    const to: Rect = {
      x: Math.round(side === "right" ? strip.x : side === "left" ? strip.x + strip.w - w : across),
      y: Math.round(side === "below" ? strip.y : side === "above" ? strip.y + strip.h - h : down),
      w: Math.round(w),
      h: Math.round(h),
    };
    const over = others.reduce((sum, other) => sum + shared(to, other), 0);
    const lost = window.w * window.h - w * h;
    if (!best || over < best.over || (over === best.over && lost < best.lost))
      best = { to, over, lost };
  }
  return best?.to;
}
