/**
 * How a thread of Eris's work is drawn on the desk's thread canvas (ADR 0760): a line of her dots
 * along its way (`thread-way.ts`), from just outside her body to the window's frame, in its colour.
 * It grows out to the frame (her errand's spark is its head when it flies, `errand.ts`); while she
 * is at its place a light runs along it, out from her, starting again with each call; once the place is done with it stays still and faint; while
 * it waits for the person it breathes; a failed one is red with a gap in it; when its task ends it
 * shrinks back into her, quickly if the task was stopped. With reduced motion, or her work shown
 * calm (ADR 0767), nothing runs, grows or breathes. A thread can be drawn fainter (calm, or another
 * task is pointed at in the task panel) or lit (its task is). Where it goes under a window and comes
 * out, a ring marks it (ADR 0775). Pure but for the drawing context it draws on.
 */

import type { Point } from "./errand-thread";
import { ink, type Rgb } from "./palette";
import { pointOn, routeLength } from "./thread-way";
import {
  BACK_MS,
  type ErisThread,
  OUT_MS,
  PULL_MS,
  type ThreadColour,
  type ThreadPhase,
} from "./threads";

/** What the canvas takes: the few calls a thread's dots need. */
export type Pen = Pick<CanvasRenderingContext2D, "beginPath" | "arc" | "fill"> & {
  fillStyle: CanvasRenderingContext2D["fillStyle"];
};

/** The colours of the threads, from the theme's tokens. */
export type Inks = Record<ThreadColour, Rgb>;

/** One way to draw: a thread to one window. */
export interface Way {
  thread: Pick<ErisThread, "id" | "colour" | "phase" | "since" | "calls">;
  from: Point;
  to: Point;
  bend: number;
  /** The turns of a way round windows (`thread-way.ts`), when no bow keeps clear of them. */
  via?: readonly Point[];
  /** Where it goes under a window and comes out, of the way (`thread-dive.ts`, ADR 0775). */
  dives?: readonly number[];
}

/** How a thread is drawn besides its phase: fainter by `faint` (0 to 1), or `lit`, clear and bold. */
export interface Look {
  faint?: number;
  lit?: boolean;
}

/** Where a chip stands along its thread, of the way, short of what the thread ends on. */
export const CHIP_AT = 0.8;
/** How far apart her dots are along a thread, and how big. */
export const SPACING = 7;
const DOT = 1.3;
/** How much bigger a lit thread's dots are. */
const LIT = 1.4;
/** How much of the way out from her centre her body covers: no dot is drawn there. */
export const BODY_GAP = 30;
/** How long the light takes to run once along a thread, and how wide it is, of the way. */
const RUN_MS = 1600;
const RUN_WIDTH = 0.07;
/** A failed thread's gap, of the way. */
const GAP: readonly [number, number] = [0.45, 0.55];

const ease = (t: number) => 1 - (1 - t) ** 3;
const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** How clear a thread's dots are in `phase`, before any light runs along it. */
function clearness(phase: ThreadPhase, colour: ThreadColour): number {
  if (phase === "faded") return 0.4;
  if (colour === "grey") return 0.45;
  return 0.85;
}

/** The part of the way drawn now, from her (0) to the window (1), and how far it has gone. */
export function spanOf(way: Way, now: number, reduced: boolean): [number, number] {
  const { phase, since } = way.thread;
  const p = (ms: number) => (reduced ? 1 : clamp((now - since) / ms));
  if (phase === "out") return [0, ease(p(OUT_MS))];
  if (phase === "back") return [0, 1 - ease(p(BACK_MS))];
  if (phase === "pulled") return [0, 1 - p(PULL_MS)];
  return [0, 1];
}

/** Whether a thread in `phase` moves from frame to frame. */
export const moving = (phase: ThreadPhase) => phase !== "faded" && phase !== "cut";

/** Draw `way` on `pen` at `now`, in `inks`, as `look` says. */
export function drawWay(
  pen: Pen,
  way: Way,
  inks: Inks,
  now: number,
  reduced: boolean,
  look: Look = {},
): void {
  const { to, thread } = way;
  const length = routeLength(way);
  if (length <= BODY_GAP) return;
  const [, end] = spanOf(way, now, reduced);
  const start = BODY_GAP / length;
  if (end <= start) return;
  const colour = inks[thread.colour];
  let clear = look.lit ? 1 : clearness(thread.phase, thread.colour) * (look.faint ?? 1);
  if (clear <= 0) return;
  const size = look.lit ? LIT : 1;
  if (thread.phase === "waiting" && !reduced) clear *= 0.7 + 0.3 * Math.sin(now / 400);
  const running = !reduced && (thread.phase === "on" || thread.phase === "out");
  const light = running ? ((now - thread.since) % RUN_MS) / RUN_MS : -1;
  const dots = Math.floor((length * (end - start)) / SPACING);
  for (let i = 0; i <= dots; i++) {
    const t = start + (i * SPACING) / length;
    if (t > end) break;
    if (thread.phase === "cut" && t > GAP[0] && t < GAP[1]) continue;
    const near = light >= 0 ? 1 - Math.min(1, Math.abs(t - light) / RUN_WIDTH) : 0;
    const p = pointOn(way, t);
    dot(pen, p, size * DOT * (1 + 0.8 * near), ink(colour, Math.min(1, clear + 0.6 * near)));
  }
  // Where it goes under a window and comes out: a ring, so its pieces read as one thread.
  for (const t of way.dives ?? []) {
    if (t < start || t > end) continue;
    const p = pointOn(way, t);
    dot(pen, p, size * 4, ink(colour, clear * 0.25));
    dot(pen, p, size * 2, ink(colour, clear));
  }
  if (end >= 1 && thread.phase !== "back" && thread.phase !== "pulled") {
    // Where it meets the window's frame.
    dot(pen, to, size * 5, ink(colour, clear * 0.3));
    dot(pen, to, size * 2.4, ink(colour, clear));
  }
}

function dot(pen: Pen, p: Point, r: number, fill: string): void {
  pen.beginPath();
  pen.fillStyle = fill;
  pen.arc(p.x, p.y, r, 0, Math.PI * 2);
  pen.fill();
}
