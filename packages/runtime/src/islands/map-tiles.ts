/**
 * The map of her work's islands (ADR 0804), worked out from what the store keeps: the person's
 * own work first, then every island at work in the order they lie on the canvas, then those whose
 * work ended in that order (ADR 0826), each with its windows to scale in its own region. The person's own work is the free area of the view they came from
 * (or are at), with the windows of the desktop in front that no island holds; an island is the
 * room its windows have, on the desktop it lies on. An island with no window has no region:
 * nowhere to go but its task. Pure.
 */
import { windowsOf } from "../shell/actions";
import { panOf } from "../shell/Pan";
import type { DeskState } from "../shell/state";
import { zoomOf } from "../sweep/group";
import type { Rect } from "../wm/types";
import type { Island } from "./model";
import { screenOf } from "./mount";
import { freeArea, windowArea } from "./place";

/** The tile of the person's own work. */
export const HOME_TILE = "home";

/** A window in a tile: where it lies in the tile's region, each side from 0 to 1. */
export interface MapWindow extends Rect {
  id: string;
}

export interface MapTile {
  /** `HOME_TILE` for the person's own work, else the island's line. */
  key: typeof HOME_TILE | number;
  island?: Island;
  /** The person is there now. */
  here: boolean;
  /** Its region on the canvas; none for an island with no window. */
  region?: Rect;
  windows: MapWindow[];
}

const unit = (n: number) => Math.max(0, Math.min(1, n));

/** `r` as a part of `region`, cut to it; nothing when they share no room. */
function within(id: string, r: Rect, region: Rect): MapWindow | undefined {
  const x = unit((r.x - region.x) / region.w);
  const y = unit((r.y - region.y) / region.h);
  const w = unit((r.x + r.w - region.x) / region.w) - x;
  const h = unit((r.y + r.h - region.y) / region.h) - y;
  return w > 0 && h > 0 ? { id, x, y, w, h } : undefined;
}

const tiled = (windows: { id: string; x: number; y: number; w: number; h: number }[], at: Rect) =>
  windows.flatMap((p) => within(p.id, p, at) ?? []);

/** The map's tiles for `islands`, as `islandsOf` lists them. */
export function mapOf(s: DeskState, islands: Island[]): MapTile[] {
  const { away, owned, places } = s.islands;
  const lines = new Set(islands.map((i) => i.line));
  const screen = screenOf(s);
  // Where the person works: the view to come back to, or the one they are at.
  const pan = away?.home ?? panOf(s);
  const zoom = away ? 1 : zoomOf(s);
  const area = freeArea(screen, { x: 0, y: 0 });
  const view = {
    x: area.x / zoom - pan.x,
    y: area.y / zoom - pan.y,
    w: area.w / zoom,
    h: area.h / zoom,
  };
  const theirs = windowsOf(s).filter((p) => {
    const line = owned[p.id]?.line;
    return !p.floating && (line === undefined || !lines.has(line));
  });
  const home: MapTile = { key: HOME_TILE, here: !away, region: view, windows: tiled(theirs, view) };
  const slot = (i: Island) => places[i.line]?.slot ?? Number.POSITIVE_INFINITY;
  const ended = (i: Island) => (i.group === "ended" ? 1 : 0);
  const rest = [...islands]
    .sort((a, b) => ended(a) - ended(b) || slot(a) - slot(b) || a.n - b.n)
    .map((island): MapTile => {
      const place = places[island.line];
      const here = away?.line === island.line;
      if (!place) return { key: island.line, island, here, windows: [] };
      const region = windowArea(place);
      const held = (s.wm.windows[place.desktop] ?? []).filter(
        (p) => owned[p.id]?.line === island.line,
      );
      return { key: island.line, island, here, region, windows: tiled(held, region) };
    });
  return [home, ...rest];
}
