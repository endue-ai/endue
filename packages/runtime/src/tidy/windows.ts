/**
 * The windows tidying is about (ADR 0803). A plain window is one the person moves on the canvas:
 * not floating, not filling the app or a part of it, not pinned; the others stay where they are,
 * as they do for tile and cascade (ADR 0116). Tidying takes the plain windows the person sees:
 * a third of each or more on screen. At a work island (ADR 0800) those are the island's.
 */
import type { SurfacePlacement } from "../modes/types";
import { desktopId, windowsOf } from "../shell/actions";
import { panOf } from "../shell/Pan";
import type { DeskState } from "../shell/state";
import type { Rect } from "../wm/types";
import { inSight, sight, viewArea } from "./layout";

export const plain = (p: SurfacePlacement): boolean => p.floating !== true && !p.fill && !p.pinned;

export const rectOf = (p: Rect): Rect => ({ x: p.x, y: p.y, w: p.w, h: p.h });

const screenOf = (s: DeskState) =>
  s.wm.screen.w > 0 && s.wm.screen.h > 0 ? s.wm.screen : { w: 1440, h: 900 };

const zoomOf = (s: DeskState): number => s.zoom[desktopId(s)] ?? 1;

/** The free area of the view the person is at, on the canvas. */
export const areaOf = (s: DeskState): Rect => viewArea(screenOf(s), panOf(s), zoomOf(s));

/** The plain windows of the desktop in front the person sees, in desk order. */
export function inView(s: DeskState): SurfacePlacement[] {
  const view = sight(screenOf(s), panOf(s), zoomOf(s));
  return windowsOf(s).filter((p) => plain(p) && inSight(p, view));
}
