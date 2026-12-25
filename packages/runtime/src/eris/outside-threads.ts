/**
 * Her threads that leave the desk (ADR 0790): a thread to a window popped out of the desk (issue
 * 235), or to an app outside it (`os-apps.ts`), is drawn on to that window by the see-through
 * overlay over other apps (ADR 0635), which the shell keeps. The desk's page tells the shell which
 * threads leave and where she is on the page (`OutsideHost.show`); the shell finds each target on the
 * screen and says where it lies from the page (`placed`), so the page's own part of the thread runs
 * straight from her toward it and the overlay goes on along the same line outside the desk's window.
 *
 * Outside the desk her work shows only while she is at the window (out, on it, waiting for the person,
 * or cut), never once it is done with. Rich, it `moves` there too (ADR 0953): small lights run along
 * the line to a well lit rim, and her light glides to where she presses. Calm, or with less motion
 * asked for, it is a still rim at most half lit and a still line of her dots. Where her latest answer lies in another app's window (a computer
 * call's `focus`, ADR 0792), the thread goes to that window, and the overlay ticks its margin beside
 * each region, with a dot beside each she read there before, as the desk does (ADR 0760). Nothing leaves the desk while her work display is off, or while the
 * person turned off showing it outside the desk (`desk.eris.threads.outside`). The overlay hides it
 * all while the screen is shared, as every mark over other apps (ADR 0632).
 */
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { outWindows } from "../surface/placed";
import { erisAt } from "./errand-targets";
import type { Point } from "./errand-thread";
import { type EarlierReads, earlierReads, type Region } from "./thread-ticks";
import type { PlacedThread, ThreadColour, ThreadPhase } from "./threads";
import { endsIn, toAgent } from "./threads-mount";
import {
  GLOW_MOST,
  type Intensity,
  intensityOf,
  movesAt,
  outsideOn,
  touchesThreads,
} from "./threads-settings";

/** A thread that leaves the desk, as the shell draws it. */
export interface OutsideThread {
  id: string;
  colour: ThreadColour;
  /** How brightly its window's rim shows, at most `OUTSIDE_MOST`, or `OUTSIDE_MOVING` where it moves. */
  level: number;
  /** A window popped out of the desk: its id, and its frame in points of the OS's screens. */
  out?: { window: string; x: number; y: number; w: number; h: number };
  /** Or an app outside the desk, by bundle id or name, */
  app?: string;
  /** and one of its windows by the OS's number, when a call named one or her answer lies in one; */
  window?: number;
  /** where in that window her latest answer lies, in its points, and what she read there before. */
  regions?: Region[];
  earlier?: Region[];
}

/** What the desk's page sends the shell. */
export interface OutsideReport {
  threads: OutsideThread[];
  /** Where she is on the page, in its CSS pixels; null while no thread leaves. */
  eris: Point | null;
  /** Whether what she does outside the desk moves, her light where she presses included (ADR 0953). */
  moves: boolean;
}

/** Where the shell found a thread's window, in the page's CSS pixels. */
export interface OutsideEnd {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The shell's side: the desk's page sends, and hears where each window was found. */
export interface OutsideHost {
  show(report: OutsideReport): void;
  placed(listener: (ends: OutsideEnd[]) => void): () => void;
}

/** The most a rim outside the desk is lit where it is still (ADR 0790), and where it moves (ADR 0953). */
export const OUTSIDE_MOST = GLOW_MOST.calm;
export const OUTSIDE_MOVING = 0.9;
/** The phases a thread shows outside the desk in: while she is at its window. */
const SHOWN = new Set<ThreadPhase>(["out", "on", "waiting", "cut"]);

/** Where `t` ends outside the desk now, if it does. */
function targetOf(
  s: DeskState,
  t: PlacedThread,
): Pick<OutsideThread, "out" | "app" | "window"> | undefined {
  // The window her latest answer lies in, of another app (ADR 0792), else the one a call named.
  const window = t.focus?.window ?? t.osWindow;
  const named = window === undefined ? {} : { window };
  if (t.os || t.osWindow !== undefined) return { ...(t.os ? { app: t.os } : {}), ...named };
  // A thread with a window on the desktop in front, or to an agent, stays on the desk.
  if (t.windows.length || toAgent(t)) return undefined;
  if (window !== undefined) return named;
  const ends = endsIn(s, t);
  const p = outWindows(s).find((w) => w.out && ends(w.id));
  if (!p?.out) return undefined;
  return { out: { window: p.id, ...p.out } };
}

/** Where in window `window` her latest answer lies, and what she read there before (ADR 0792). */
function marksOf(
  t: PlacedThread,
  window: number | undefined,
  earlier?: EarlierReads,
): Pick<OutsideThread, "regions" | "earlier"> {
  const focus = t.focus;
  if (focus?.window === undefined || focus.window !== window || t.phase === "out") return {};
  const before = earlier?.of(`${t.id}#${window}`, focus.regions) ?? [];
  return {
    ...(focus.regions.length ? { regions: focus.regions } : {}),
    ...(before.length ? { earlier: before } : {}),
  };
}

/**
 * The threads of `threads` that leave the desk, at `intensity`, with `outside` on or off, and whether
 * they move there; `earlier` keeps what each read before in another app's window.
 */
export function outsideOf(
  s: DeskState,
  threads: readonly PlacedThread[],
  intensity: Intensity,
  outside: boolean,
  earlier?: EarlierReads,
  moves = false,
): OutsideThread[] {
  if (intensity === "off" || !outside) return [];
  return threads.flatMap((t) => {
    if (!SHOWN.has(t.phase)) return [];
    const target = targetOf(s, t);
    if (!target) return [];
    const level = Math.min(moves ? OUTSIDE_MOVING : OUTSIDE_MOST, t.level);
    const marks = marksOf(t, target.window, earlier);
    return [{ id: t.id, colour: t.colour, level, ...target, ...marks }];
  });
}

/** Nothing leaves the desk, and nothing moves outside it. */
const NONE: OutsideReport = { threads: [], eris: null, moves: false };
const STILL = JSON.stringify(NONE);

type Ctx = Pick<ShellCtx, "store"> & Partial<Pick<ShellCtx, "runtime" | "reduced">>;

/** Where she is on the page: her body's centre in `root`, moved by where `root` lies. */
function pageAt(root: HTMLElement): Point {
  const at = root.getBoundingClientRect();
  const her = erisAt(root);
  return { x: her.x + at.x, y: her.y + at.y };
}

/**
 * Tell `host` which of her threads leave the desk whenever that changes, and keep the store's
 * `erisOutside` from where it found their windows; returns the end, which takes them all away.
 */
export function mountOutside(
  ctx: Ctx,
  host: OutsideHost | undefined,
  root?: HTMLElement,
): () => void {
  if (!host) return () => undefined;
  const settings = ctx.runtime?.settings;
  let sent = "";
  const earlier = earlierReads();
  const send = () => {
    const s = ctx.store.get();
    const on = outsideOn(settings);
    const intensity = intensityOf(settings);
    const moves = on && movesAt(intensity, ctx.reduced?.() ?? false);
    const threads = outsideOf(s, s.erisThreads, intensity, on, earlier, moves);
    // What a thread read before goes with it (keys: the thread's id, `#`, the window's number).
    const ids = new Set(s.erisThreads.map((t) => t.id));
    earlier.keep((key) => ids.has(key.slice(0, key.lastIndexOf("#"))));
    const eris = threads.length && root ? pageAt(root) : null;
    const report: OutsideReport = { threads, eris, moves };
    const said = JSON.stringify(report);
    if (said === sent) return;
    sent = said;
    host.show(report);
  };
  const offStore = ctx.store.watch((s) => [s.erisThreads, s.wm.layouts], send);
  const offSettings = settings?.onChange?.((keys) => {
    if (touchesThreads(keys)) send();
  });
  // The person asks the desk, or the OS, for less motion or for more.
  const offThemes = ctx.runtime?.themes?.onChange(send);
  const offPlaced = host.placed((ends) => {
    const s = ctx.store.get();
    // A thread gone since the shell looked has no window outside any more.
    const kept = ends.filter((e) => s.erisThreads.some((t) => t.id === e.id));
    if (JSON.stringify(kept) !== JSON.stringify(s.erisOutside))
      ctx.store.set({ erisOutside: kept });
  });
  send();
  return () => {
    offStore();
    offSettings?.();
    offThemes?.();
    offPlaced();
    if (sent && sent !== STILL) host.show(NONE);
    ctx.store.set({ erisOutside: [] });
  };
}
