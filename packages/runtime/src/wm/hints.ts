/**
 * What an app's manifest asks of its window (`SurfaceWindow` in specs/app v0, ADR 0226), as
 * the window manager reads it (`WindowHints` in crates/desk-wm): the page's first size, its
 * smallest, and whether the person can resize the window. `opens` is the shell's to read: only a
 * desk with a compositor has OS windows.
 */
import type { SurfaceWindow } from "@endue-ai/bridge";
import type { WindowHints } from "./types";

/** The page a side surface's window opens with: a list reads best in a narrow column. */
const SIDE = { w: 400, h: 640 };

/**
 * The hints of a manifest's `window` block and its surface's placement; undefined when they ask
 * nothing of the canvas.
 */
export function windowHints(
  window: SurfaceWindow | undefined,
  placement?: string,
): WindowHints | undefined {
  const { size, minSize, resizable } = window ?? {};
  const side = placement === "left" || placement === "right";
  const hints: WindowHints = {
    ...(side && { size: SIDE }),
    ...(size && { size: { w: size.width, h: size.height } }),
    ...(minSize && { min: { w: minSize.width, h: minSize.height } }),
    ...(resizable === false && { fixed: true }),
  };
  return Object.keys(hints).length > 0 ? hints : undefined;
}
