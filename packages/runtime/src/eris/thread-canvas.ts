/**
 * The desk's thread canvas (ADR 0760): the threads of Eris's work (`erisThreads`) drawn in her
 * dots over the open desk, each from her to the frame of every window it ends on, bent round the
 * other windows (`thread-way.ts`), and never over a window: every window of the desktop in front is
 * cut out of what the canvas draws, as the compositor shows the page only where no window lies. A
 * place's latest line (`gist`) comes out of the window and rides back along its thread as a chip,
 * to stand near the window's end, shown only where it lies over open desk, and none while the
 * screen is shared (ADR 0632). A thread to an agent ends on its window, else on the ring of its
 * floating profile, else on its row on the agent bar (ADR 0766), and her moons draw no thread of
 * their own to it; any other thread whose place has no window on screen is drawn by her errand's
 * spark beside her. A baton passing from one agent to the next rides its own chip through her
 * (`thread-baton.ts`). It draws on the ticker while a thread moves, once when one changes, and
 * nothing while there is none. The canvas says what it drew (`data-ways`).
 */
import { parseColor } from "@endue-ai/ui/theme";
import { showsOverApps } from "../attention/state";
import { cubicBezier } from "../ease";
import { windowsOf } from "../shell/actions";
import { roundPoint } from "../shell/agent-links";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import { rowOf } from "../shell/hand-over";
import { IDLE } from "../shell/ticker";
import { type Box, borderPoint, boxOf, erisAt, type Seen, windowBox } from "./errand-targets";
import type { Point } from "./errand-thread";
import type { Rgb } from "./palette";
import { Relays, STAY_MS } from "./thread-baton";
import { CHIP_AT, drawWay, type Inks, moving, type Way } from "./thread-draw";
import { drawTicks, type Region, ticksOf } from "./thread-ticks";
import { bendOf, bow } from "./thread-way";
import type { PlacedThread, ThreadColour } from "./threads";

type Ctx = Pick<ShellCtx, "store" | "ticker" | "reduced"> &
  Partial<Pick<ShellCtx, "pages" | "held" | "attention">>;

/**
 * How far above its thread a chip sits; it stands at `CHIP_AT` of the way. A new line comes out at
 * the window's end and rides back along the thread to there in `RIDE_MS`.
 */
const CHIP_LIFT = 10;
export const RIDE_MS = 720;
const rideEase = cubicBezier(0.2, 0, 0.2, 1);
/** The phases a window's margin shows where her work lies in it: while her task runs there. */
const TICKED = new Set<PlacedThread["phase"]>(["on", "waiting", "faded", "cut"]);
/** A window's title bar, when the desk cannot find the box its app is drawn in. */
const TITLE = 36;
/** How often the colours are read again from the theme. */
const INKS_MS = 1000;

const TOKENS: Record<ThreadColour, string> = {
  gold: "eris",
  blue: "info",
  grey: "text-muted",
  amber: "warning",
  red: "danger",
};

function readInks(el: Element): Inks {
  const css = getComputedStyle(el);
  const tone = (token: string): Rgb => {
    const c = parseColor(css.getPropertyValue(`--desk-${token}`).trim());
    return c ? [c[0], c[1], c[2]] : [0, 0, 0];
  };
  const entries = Object.entries(TOKENS).map(([k, token]) => [k, tone(token)]);
  return Object.fromEntries(entries) as Inks;
}

/** The boxes of the windows of the desktop in front, in `host`'s coordinates, by id. */
export function windowBoxes(
  host: HTMLElement,
  ctx: Seen & Partial<Pick<ShellCtx, "held">>,
): Map<string, Box> {
  const boxes = new Map<string, Box>();
  for (const w of windowsOf(ctx.store.get())) {
    const box = windowBox(host, w.id, ctx);
    if (box && box.w > 0 && box.h > 0) boxes.set(w.id, box);
  }
  return boxes;
}

/**
 * The box window `id`'s app is drawn in, which an answer's regions are measured from: its first
 * pane's body, else the window less its title bar.
 */
export function bodyBox(
  host: HTMLElement,
  ctx: Pick<ShellCtx, "pages">,
  id: string,
  frame: Box,
): Box {
  const section =
    ctx.pages?.section(id, host) ??
    [...host.querySelectorAll<HTMLElement>(".surface[data-surface]")].find(
      (el) => el.dataset.surface === id,
    );
  const body = section?.querySelector(".pane-body");
  if (body && body.getClientRects().length > 0) return boxOf(body, host, ctx.pages);
  return { x: frame.x, y: frame.y + TITLE, w: frame.w, h: Math.max(0, frame.h - TITLE) };
}

/**
 * Something on screen a thread ends on, by id, and its box in the host's coordinates; a round one
 * (an agent's floating profile) is met at its ring.
 */
export interface End {
  id: string;
  box: Box;
  round?: boolean;
}

/** Where an agent's thread ends on screen when no window of it does (ADR 0766). */
export type AgentEnd = (view: string, on: NonNullable<PlacedThread["on"]>) => End | undefined;

/**
 * Agent `view`'s floating profile, at its face's ring, or its row on the agent bar, in `host`: the
 * row too while its profile is not drawn.
 */
export function agentEndIn(host: HTMLElement, ctx: Pick<ShellCtx, "pages">): AgentEnd {
  const shown = (el: Element | null | undefined) => (el?.getClientRects().length ? el : undefined);
  return (view, on) => {
    const doc = host.ownerDocument;
    const face =
      on === "float"
        ? shown(
            [...doc.querySelectorAll<HTMLElement>(".agent-float")]
              .find((f) => f.dataset.view === view)
              ?.querySelector(".agent-float-anchor"),
          )
        : undefined;
    const el = face ?? shown(rowOf(doc, view));
    if (!el) return undefined;
    return { id: view, box: boxOf(el, host, ctx.pages), ...(face ? { round: true } : {}) };
  };
}

/**
 * What `thread` ends on, on screen: the frame of each window it names, else, for an agent, its
 * profile or bar row (`agent`). The one place that says so; a thread with no end on screen is
 * drawn by her errand's spark beside her.
 */
export function endsOf(
  thread: PlacedThread,
  boxes: ReadonlyMap<string, Box>,
  agent?: AgentEnd,
): End[] {
  const shown = thread.windows.flatMap((id) => {
    const box = boxes.get(id);
    return box ? [{ id, box }] : [];
  });
  if (shown.length || !thread.view || !thread.on) return shown;
  const end = agent?.(thread.view, thread.on);
  return end ? [end] : [];
}

/** The way from her to `end`'s border, bent round the windows other than it. */
export function wayToEnd(
  host: HTMLElement,
  boxes: ReadonlyMap<string, Box>,
  end: End,
): { from: Point; to: Point; bend: number } {
  const from = erisAt(host);
  const to = end.round ? roundPoint(end.box, from) : borderPoint(end.box, from);
  const others = [...boxes].filter(([other]) => other !== end.id).map(([, b]) => b);
  return { from, to, bend: bendOf(from, to, others) };
}

/** The way from her to window `id`'s frame, bent round the other windows; none if it is not on screen. */
export function wayTo(
  host: HTMLElement,
  boxes: ReadonlyMap<string, Box>,
  id: string,
): { from: Point; to: Point; bend: number } | undefined {
  const box = boxes.get(id);
  return box ? wayToEnd(host, boxes, { id, box }) : undefined;
}

/** A way drawn: its thread and what it ends on. */
export type Placed = Way & { thread: PlacedThread; end: string };

/** The ways of `threads`, one per end each has on screen. */
export function waysOf(
  host: HTMLElement,
  boxes: ReadonlyMap<string, Box>,
  threads: readonly PlacedThread[],
  agent?: AgentEnd,
): Placed[] {
  return threads.flatMap((thread) =>
    endsOf(thread, boxes, agent).map((end) => ({
      thread,
      end: end.id,
      ...wayToEnd(host, boxes, end),
    })),
  );
}

/**
 * Where a chip `width` by `height` sits on `way` at `t` of it (0 at her, 1 at its end): centred
 * above the thread's point there. A chip that rides along a thread moves `t`.
 */
export function chipBox(way: Way, t: number, width: number, height: number): Box {
  const at = bow(way.from, way.to, t, way.bend);
  return { x: at.x - width / 2, y: at.y - CHIP_LIFT - height, w: width, h: height };
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Mount the canvas and its chips on `host`; returns their end. */
export function mountThreadCanvas(host: HTMLElement, ctx: Ctx): () => void {
  const canvas = h("canvas", { class: "eris-threads", "aria-hidden": "true" }) as HTMLCanvasElement;
  const chips = h("div", { class: "eris-thread-chips", "aria-hidden": "true" });
  host.prepend(canvas, chips);
  /** Asked for once there is a thread to draw. */
  let pen: CanvasRenderingContext2D | null | undefined;
  const shown = new Map<string, HTMLElement>();
  let inks: Inks | undefined;
  let inked = Number.NEGATIVE_INFINITY;
  let drew = false;
  const agentEnd = agentEndIn(host, ctx);
  /** The batons passing between agents (JN-03), and each one's chip, by its thread. */
  const relays = new Relays();
  const batons = new Map<string, HTMLElement>();
  let later: (() => void) | undefined;

  /** When each chip's line came: it rides back along its thread from then. */
  const came = new Map<string, number>();
  /** Each thread's latest answer's regions, and the regions it read before them. */
  const read = new Map<string, { latest: string; before: Region[] }>();
  /** The regions `thread` read before its latest answer's, kept while it is drawn. */
  const earlierOf = (thread: PlacedThread): Region[] => {
    const latest = JSON.stringify(thread.focus?.regions ?? []);
    const kept = read.get(thread.id);
    if (!kept) {
      read.set(thread.id, { latest, before: [] });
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
  };

  /** Put `chip` at `t` of `way`, hidden where it would lie over a window. */
  const put = (chip: HTMLElement, way: Way, t: number, boxes: readonly Box[]) => {
    const box = chipBox(way, t, chip.offsetWidth, chip.offsetHeight);
    chip.hidden = boxes.some((b) => overlaps(box, b));
    chip.style.transform = `translate(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px)`;
  };

  /** Place `way`'s chip; whether it is still riding back. */
  const chipFor = (way: Way & { thread: PlacedThread }, boxes: readonly Box[], now: number) => {
    const { thread } = way;
    let chip = shown.get(thread.id);
    if (!chip) {
      chip = h("span", { class: "eris-thread-chip" });
      chips.append(chip);
      shown.set(thread.id, chip);
    }
    chip.dataset.thread = thread.id;
    chip.dataset.colour = thread.colour;
    if (chip.textContent !== thread.gist) {
      chip.textContent = thread.gist ?? "";
      came.set(thread.id, now);
    }
    const rode = ctx.reduced() ? 1 : Math.min(1, (now - (came.get(thread.id) ?? now)) / RIDE_MS);
    put(chip, way, 1 - (1 - CHIP_AT) * rideEase(rode), boxes);
    return rode < 1;
  };

  let ticked = 0;
  /** The marks in the margin of the window `way` ends on, while its thread is there. */
  const ticksFor = (way: Placed, boxes: Map<string, Box>) => {
    const { thread } = way;
    const frame = boxes.get(way.end);
    if (!frame || !TICKED.has(thread.phase)) return [];
    const regions = thread.focus?.regions ?? [];
    const earlier = earlierOf(thread);
    if (!regions.length && !earlier.length) return [];
    const others = [...boxes].filter(([id]) => id !== way.end).map(([, b]) => b);
    const body = bodyBox(host, ctx, way.end, frame);
    return ticksOf(frame, body, way.from, regions, earlier, others);
  };

  const draw = (now: number): unknown => {
    const threads = ctx.store.get().erisThreads;
    if (!threads.length && !drew) return IDLE;
    const reduced = ctx.reduced();
    const boxes = windowBoxes(host, ctx);
    const ways = waysOf(host, boxes, threads, agentEnd);
    const said = ways.map(
      (w) => `${w.thread.id}>${w.to.x.toFixed(0)},${w.to.y.toFixed(0)}:${w.thread.phase}`,
    );
    const list = said.join(" ");
    if (canvas.dataset.ways !== list) canvas.dataset.ways = list;
    if (ways.length && pen === undefined) pen = canvas.getContext("2d");
    if (pen) {
      const scale = host.ownerDocument.defaultView?.devicePixelRatio ?? 1;
      const width = Math.round(host.clientWidth * scale);
      const height = Math.round(host.clientHeight * scale);
      if (canvas.width !== width || canvas.height !== height)
        [canvas.width, canvas.height] = [width, height];
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, host.clientWidth, host.clientHeight);
      if (now - inked >= INKS_MS || !inks) [inks, inked] = [readInks(host), now];
      pen.save();
      // Every window is cut out: nothing of a thread is drawn over one.
      pen.beginPath();
      pen.rect(0, 0, host.clientWidth, host.clientHeight);
      for (const b of boxes.values()) pen.rect(b.x, b.y, b.w, b.h);
      pen.clip("evenodd");
      for (const way of ways) drawWay(pen, way, inks, now, reduced);
      ticked = 0;
      for (const way of ways) {
        const ticks = ticksFor(way, boxes);
        ticked += ticks.length;
        drawTicks(pen, ticks, inks[way.thread.colour]);
      }
      pen.restore();
    }
    if (canvas.dataset.ticks !== String(ticked)) canvas.dataset.ticks = String(ticked);
    // A chip for each thread with a line, at its first window, while the screen is not shared.
    const sharing = !!ctx.attention && !showsOverApps(ctx.attention.now());
    const chipped = new Set<string>();
    let riding = false;
    // A baton passing between agents goes in its own chip, in her colour, in place of the line.
    const passed = new Set<string>();
    for (const { way, spot } of relays.spots(ways, now, reduced)) {
      const { thread } = way;
      if (sharing || !thread.relay) continue;
      passed.add(thread.id);
      const chip =
        batons.get(thread.id) ?? chips.appendChild(h("span", { class: "eris-thread-chip" }));
      batons.set(thread.id, chip);
      Object.assign(chip.dataset, { thread: thread.id, baton: thread.baton });
      chip.dataset.colour = thread.baton === "held" ? "amber" : "gold";
      if (chip.textContent !== thread.relay) chip.textContent = thread.relay;
      put(chip, way, spot.t, [...boxes.values()]);
      if (spot.moves) riding = true;
    }
    for (const [id, chip] of batons) {
      if (passed.has(id)) continue;
      chip.remove();
      batons.delete(id);
    }
    // With reduced motion nothing runs on frames: the frame after a baton's stay takes it away.
    if (reduced && passed.size && !later) {
      later = ctx.ticker.after(STAY_MS, () => {
        later = undefined;
        ctx.ticker.wake();
      });
    }
    for (const way of ways) {
      const { thread } = way;
      if (sharing || !thread.gist || chipped.has(thread.id) || passed.has(thread.id)) continue;
      if (thread.phase === "back" || thread.phase === "pulled" || thread.phase === "out") continue;
      chipped.add(thread.id);
      if (chipFor(way, [...boxes.values()], now)) riding = true;
    }
    for (const [id, chip] of shown) {
      if (chipped.has(id)) continue;
      chip.remove();
      shown.delete(id);
      came.delete(id);
    }
    const drawn = new Set(threads.map((t) => t.id));
    for (const id of read.keys()) if (!drawn.has(id)) read.delete(id);
    drew = ways.length > 0;
    const moves = riding || ways.some((w) => moving(w.thread.phase));
    return moves && !reduced ? undefined : IDLE;
  };

  const off = ctx.ticker.add(draw);
  const offStore = ctx.store.watch(
    (s) => [s.erisThreads, s.wm.front, s.floats],
    () => ctx.ticker.wake(),
  );
  const offShare = ctx.attention?.watch(() => ctx.ticker.wake());
  return () => {
    off();
    offStore();
    offShare?.();
    later?.();
    canvas.remove();
    chips.remove();
  };
}
