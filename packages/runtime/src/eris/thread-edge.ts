/**
 * A thread to something off the screen (ADR 0769): the canvas zoomed in or panned away (ADR 0550)
 * leaves a window a thread goes to out of sight, so the way stops just inside the screen's edge,
 * toward it, and a chip there says which way, what is there and that it is off the screen; a press
 * on it brings it into sight (`thread-link.ts`). Pure.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";
import type { Box } from "./errand-targets";
import type { Point } from "./errand-thread";

/** How far inside the screen's edge a way to something off it stops. */
export const EDGE = 28;

/**
 * Where the way from `from` toward `box` leaves the screen (`width` by `height`, less `EDGE`), when
 * `box` lies wholly off it; undefined while any of it is on the screen.
 */
export function edgeToward(
  from: Point,
  box: Box,
  width: number,
  height: number,
): Point | undefined {
  const on = box.x < width && box.x + box.w > 0 && box.y < height && box.y + box.h > 0;
  if (on || !width || !height) return undefined;
  const to = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const room = {
    x: EDGE,
    y: EDGE,
    w: Math.max(1, width - 2 * EDGE),
    h: Math.max(1, height - 2 * EDGE),
  };
  const inside = {
    x: Math.min(room.x + room.w, Math.max(room.x, from.x)),
    y: Math.min(room.y + room.h, Math.max(room.y, from.y)),
  };
  // The point of the room's border on the way out toward the box.
  const dx = to.x - inside.x;
  const dy = to.y - inside.y;
  const sx =
    dx > 0 ? (room.x + room.w - inside.x) / dx : dx < 0 ? (room.x - inside.x) / dx : Infinity;
  const sy =
    dy > 0 ? (room.y + room.h - inside.y) / dy : dy < 0 ? (room.y - inside.y) / dy : Infinity;
  const s = Math.min(sx, sy, 1);
  return { x: inside.x + dx * s, y: inside.y + dy * s };
}

const ARROWS = ["→", "↘", "↓", "↙", "←", "↖", "↑", "↗"] as const;

/**
 * What the chip at the screen's edge says: which way, what is there and that it is off the screen,
 * as `← Terminal · off screen`.
 */
export function edgeLabel(
  lang: Language,
  name: string,
  at: Point,
  screen: { width: number; height: number },
): string {
  const angle = Math.atan2(at.y - screen.height / 2, at.x - screen.width / 2);
  const arrow = ARROWS[(Math.round(angle / (Math.PI / 4)) + 8) % 8] ?? "→";
  return `${arrow} ${name} · ${erisText(lang, "thread.offScreen")}`;
}
