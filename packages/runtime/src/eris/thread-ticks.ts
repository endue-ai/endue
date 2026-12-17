/**
 * Where in a window her work lies, shown from outside it (ADR 0760): a short tick in the margin just
 * outside the frame, on the side that faces her, beside each region of the place's latest answer
 * (`focus`), and a small dot beside each region she read earlier in the task. A tick lies past the
 * frame's rim, so nothing is drawn over the window; where another window lies in that margin, no
 * tick or dot is drawn there at all.
 */
import type { CmdFocus } from "@endue-ai/bridge";
import type { Box } from "./errand-targets";
import { ink, type Rgb } from "./palette";
import type { Pen } from "./thread-draw";

/** What draws a tick: a pen that strokes lines too. */
export type TickPen = Pen &
  Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "stroke"> & {
    strokeStyle: CanvasRenderingContext2D["strokeStyle"];
    lineWidth: number;
    lineCap: CanvasLineCap;
  };

/** How far outside the frame a tick lies (the rim reaches 3 px out), and the strip it needs. */
export const MARGIN = 7;
const STRIP = 4;
/** The shortest tick, so a one-line region still shows. */
const LEAST = 6;

export type Region = CmdFocus["regions"][number];

/** A mark in a window's margin: a tick beside a region now, or a dot beside one read before. */
export interface Tick {
  x: number;
  from: number;
  to: number;
  kind: "read" | "write";
  /** A region of the latest answer; else one read earlier. */
  now: boolean;
}

/**
 * The marks beside window `frame` for `regions` (now) and `earlier` ones, in the coordinates of
 * `body`, the box the regions are measured from; on the side of `towards`. None where a box in
 * `others` lies in the margin. The regions are in the surface's CSS pixels, drawn `scale` times as
 * large (the desk's zoom, ADR 0550).
 */
export function ticksOf(
  frame: Box,
  body: Box,
  towards: { x: number },
  regions: readonly Region[],
  earlier: readonly Region[],
  others: readonly Box[],
  scale = 1,
): Tick[] {
  const left = towards.x < frame.x + frame.w / 2;
  const x = left ? frame.x - MARGIN : frame.x + frame.w + MARGIN;
  const free = (from: number, to: number) =>
    !others.some((b) => b.x < x + STRIP && x - STRIP < b.x + b.w && b.y < to && from < b.y + b.h);
  const mark = (r: Region, now: boolean): Tick[] => {
    const top = Math.max(body.y, body.y + r.y * scale);
    const bottom = Math.min(body.y + body.h, body.y + (r.y + r.height) * scale);
    if (bottom <= top) return [];
    const middle = (top + bottom) / 2;
    const half = Math.max(LEAST, bottom - top) / 2;
    const tick = { x, from: middle - half, to: middle + half, kind: r.kind, now };
    return free(tick.from, tick.to) ? [tick] : [];
  };
  return [...earlier.flatMap((r) => mark(r, false)), ...regions.flatMap((r) => mark(r, true))];
}

/** What each thread read before its latest answer, for the dots beside the regions. */
export interface EarlierReads {
  /** The read regions of the answers before `latest`, the latest answer's of the thread at `key`. */
  of(key: string, latest: readonly Region[]): Region[];
  /** Forget the threads `kept` turns down. */
  keep(kept: (key: string) => boolean): void;
}

/** A keeper of what each thread read before its latest answer, by a key of the thread's. */
export function earlierReads(): EarlierReads {
  const read = new Map<string, { latest: string; before: Region[] }>();
  return {
    of(key, regions) {
      const latest = JSON.stringify(regions);
      const kept = read.get(key);
      if (!kept) {
        read.set(key, { latest, before: [] });
        return [];
      }
      if (kept.latest !== latest) {
        const was: Region[] = JSON.parse(kept.latest);
        const seen = new Set(kept.before.map((r) => JSON.stringify(r)));
        for (const r of was) {
          if (r.kind === "read" && !seen.has(JSON.stringify(r))) kept.before.push(r);
        }
        kept.latest = latest;
      }
      return kept.before;
    },
    keep(kept) {
      for (const key of read.keys()) if (!kept(key)) read.delete(key);
    },
  };
}

/** Draw `ticks` in colour `rgb`. */
export function drawTicks(pen: TickPen, ticks: readonly Tick[], rgb: Rgb): void {
  for (const t of ticks) {
    pen.beginPath();
    if (t.now) {
      pen.strokeStyle = ink(rgb, t.kind === "write" ? 1 : 0.85);
      pen.lineWidth = 2;
      pen.lineCap = "round";
      pen.moveTo(t.x, t.from);
      pen.lineTo(t.x, t.to);
      pen.stroke();
    } else {
      pen.fillStyle = ink(rgb, 0.5);
      pen.arc(t.x, (t.from + t.to) / 2, 1.5, 0, Math.PI * 2);
      pen.fill();
    }
  }
}
