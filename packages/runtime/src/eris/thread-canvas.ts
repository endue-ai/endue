/**
 * The desk's thread canvas (ADR 0760): the threads of Eris's work (`erisThreads`) drawn in her
 * dots over the open desk, each from her to the frame of every window it ends on, bent round the
 * other windows (`thread-way.ts`), and never over a window: every window of the desktop in front is
 * cut out of what the canvas draws, as the compositor shows the page only where no window lies. A
 * place's latest line (`gist`) rides back along its thread as a chip (`thread-chips.ts`). How
 * strongly it all shows is the person's (`threads-settings.ts`, ADR 0767): calm draws the threads
 * still and faint, off draws nothing; and pointing at a task in the task panel lights its threads
 * and dims the rest, as a press on a thread opens its step there (`thread-link.ts`). A thread to an
 * agent ends on the ring of its floating profile, else on its row on the agent bar (ADR 0766, ADR
 * 0770), and her moons draw no thread of their own to it; any other thread whose place has no window
 * on screen is drawn by her errand's spark beside her. On a crowded desk a thread ends on a part of
 * its window's frame no window covers, goes round groups of touching windows, and marks where it
 * goes under one and comes out (`thread-dive.ts`, ADR 0775). A baton passing from one agent to the next rides its own chip through her
 * (`thread-baton.ts`). It draws on the ticker while a thread moves, once when one changes, and
 * nothing while there is none. The canvas says what it drew (`data-ways`), how strongly
 * (`data-intensity`) and which threads it lit (`data-lit`).
 */
import { parseColor } from "@endue-ai/ui/theme";
import { showsOverApps } from "../attention/state";
import { type IslandEndOf, islandEndIn } from "../islands/thread-end";
import { windowsOf } from "../shell/actions";
import { roundPoint } from "../shell/agent-links";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import { rowOf } from "../shell/hand-over";
import { IDLE } from "../shell/ticker";
import { scaleOf } from "../sweep/group";
import { type Box, boxOf, erisAt, type Seen, windowBox } from "./errand-targets";
import { outsideBoxes, outsideWay } from "./outside-way";
import type { Rgb } from "./palette";
import { mountChips } from "./thread-chips";
import { divesOf, openBorder, routeRound } from "./thread-dive";
import { BODY_GAP, drawWay, type Inks, moving, type Way } from "./thread-draw";
import { edgeLabel, edgeToward } from "./thread-edge";
import { matches, mountThreadLink } from "./thread-link";
import { drawTicks, earlierReads, ticksOf } from "./thread-ticks";
import type { Route } from "./thread-way";
import type { PlacedThread, ThreadColour } from "./threads";
import { chipsOn, FAINT, intensityOf, movesAt, touchesThreads } from "./threads-settings";

type Ctx = Pick<ShellCtx, "store" | "ticker" | "reduced"> &
  Partial<Pick<ShellCtx, "pages" | "held" | "attention" | "runtime">>;
/** The phases a window's margin shows where her work lies in it: while her task runs there. */
const TICKED = new Set<PlacedThread["phase"]>(["on", "waiting", "faded", "cut"]);
/** A window's title bar, when the desk cannot find the box its app is drawn in. */
const TITLE = 36;
/** How often the colours are read again from the theme. */
const INKS_MS = 1000;
/** How faint the threads of other tasks are while one is pointed at in the task panel. */
const DIMMED = 0.3;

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

/**
 * The boxes of the windows of the desktop in front, in `host`'s coordinates, by id, back to front:
 * a window's box comes after those it stands in front of.
 */
export function windowBoxes(
  host: HTMLElement,
  ctx: Seen & Partial<Pick<ShellCtx, "held">>,
): Map<string, Box> {
  const boxes = new Map<string, Box>();
  const s = ctx.store.get();
  const z = new Map((s.wm.front ?? []).map((w) => [w.id, w.z]));
  const stacked = windowsOf(s)
    .map((w, at) => ({ w, at, z: z.get(w.id) ?? -1 }))
    .sort((a, b) => a.z - b.z || a.at - b.at);
  for (const { w } of stacked) {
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

/**
 * The way from her to `end`'s border, on a part of it no window in front covers, bent round the
 * windows other than it, round their corners over the open desk when no bend keeps clear of them
 * (`thread-way.ts`), or round each group of touching windows (`thread-dive.ts`).
 */
export function wayToEnd(host: HTMLElement, boxes: ReadonlyMap<string, Box>, end: End): Route {
  const from = erisAt(host);
  const ids = [...boxes.keys()];
  const at = ids.indexOf(end.id);
  const above = at < 0 ? [] : ids.slice(at + 1).flatMap((id) => boxes.get(id) ?? []);
  const to = end.round ? roundPoint(end.box, from) : openBorder(end.box, from, above);
  const others = [...boxes].filter(([other]) => other !== end.id).map(([, b]) => b);
  const bounds = { x: 0, y: 0, w: host.clientWidth, h: host.clientHeight };
  return { from, to, ...routeRound(from, to, others, bounds.w && bounds.h ? bounds : undefined) };
}

/** The way from her to window `id`'s frame, round the other windows; none if it is not on screen. */
export function wayTo(
  host: HTMLElement,
  boxes: ReadonlyMap<string, Box>,
  id: string,
): Route | undefined {
  const box = boxes.get(id);
  return box ? wayToEnd(host, boxes, { id, box }) : undefined;
}

/**
 * A way drawn: its thread and what it ends on; `edge` when that lies off the screen (the canvas
 * zoomed in or panned away, ADR 0550), and the way stops at the screen's edge on its way there.
 */
export type Placed = Way & { thread: PlacedThread; end: string; edge?: boolean; outside?: true };

/**
 * The ways of `threads`, one per end each has: to it on the screen, else to its island's card
 * (`island`, ADR 0800), else to the screen's edge.
 */
export function waysOf(
  host: HTMLElement,
  boxes: ReadonlyMap<string, Box>,
  threads: readonly PlacedThread[],
  agent?: AgentEnd,
  outside?: ReadonlyMap<string, Box>,
  island?: IslandEndOf,
): Placed[] {
  const from = erisAt(host);
  return threads.flatMap((thread): Placed[] => {
    // To a window outside the desk: straight toward it, as the overlay goes on (ADR 0790).
    const there = thread.windows.length ? undefined : outside?.get(thread.id);
    const straight = there && outsideWay(from, there);
    if (straight) {
      const dives = divesOf(straight, [...boxes.values()], BODY_GAP);
      const end = `outside:${thread.id}`;
      return [{ thread, end, ...straight, outside: true, ...(dives.length ? { dives } : {}) }];
    }
    /** The islands' cards this thread ends on already: one way to each. */
    const cards = new Set<string>();
    return endsOf(thread, boxes, agent).flatMap((end): Placed[] => {
      const edge = edgeToward(from, end.box, host.clientWidth, host.clientHeight);
      const card = edge ? island?.(end.id) : undefined;
      if (card && cards.has(card.id)) return [];
      if (card) cards.add(card.id);
      const to = card ?? end;
      const way =
        edge && !card
          ? wayToEnd(host, boxes, { id: end.id, box: { x: edge.x, y: edge.y, w: 0, h: 0 } })
          : wayToEnd(host, boxes, to);
      const others = [...boxes].filter(([id]) => id !== end.id).map(([, b]) => b);
      const dives = divesOf(way, others, BODY_GAP);
      return [
        {
          thread,
          end: to.id,
          ...way,
          ...(dives.length ? { dives } : {}),
          ...(edge && !card ? { edge: true } : {}),
        },
      ];
    });
  });
}

/** Mount the canvas and its chips on `host`; returns their end. */
export function mountThreadCanvas(host: HTMLElement, ctx: Ctx): () => void {
  const canvas = h("canvas", { class: "eris-threads", "aria-hidden": "true" }) as HTMLCanvasElement;
  const layer = h("div", { class: "eris-thread-chips", "aria-hidden": "true" });
  host.prepend(canvas, layer);
  const chips = mountChips(layer, ctx);
  /** Asked for once there is a thread to draw. */
  let pen: CanvasRenderingContext2D | null | undefined;
  let inks: Inks | undefined;
  let inked = Number.NEGATIVE_INFINITY;
  let drew = false;
  /** The ways drawn last, which a press on the desk picks from. */
  let drawnWays: Placed[] = [];
  const agentEnd = agentEndIn(host, ctx);
  const islandEnd = islandEndIn(host, ctx);
  const settings = ctx.runtime?.settings;
  /** The regions each thread read before its latest answer's, kept while it is drawn. */
  const earlier = earlierReads();

  let ticked = 0;
  /** The marks in the margin of the window `way` ends on, while its thread is there. */
  const ticksFor = (way: Placed, boxes: Map<string, Box>) => {
    const { thread } = way;
    const frame = boxes.get(way.end);
    // Regions in another app's window are the overlay's to mark (ADR 0792).
    if (!frame || way.edge || !TICKED.has(thread.phase) || thread.focus?.window !== undefined)
      return [];
    const regions = thread.focus?.regions ?? [];
    const before = earlier.of(thread.id, regions);
    if (!regions.length && !before.length) return [];
    const others = [...boxes].filter(([id]) => id !== way.end).map(([, b]) => b);
    const body = bodyBox(host, ctx, way.end, frame);
    return ticksOf(
      frame,
      body,
      way.from,
      regions,
      before,
      others,
      scaleOf(ctx.store.get(), way.end),
    );
  };

  const draw = (now: number): unknown => {
    const s = ctx.store.get();
    const threads = s.erisThreads;
    const intensity = intensityOf(settings);
    if (canvas.dataset.intensity !== intensity) canvas.dataset.intensity = intensity;
    if ((!threads.length || intensity === "off") && !drew) return IDLE;
    const reduced = !movesAt(intensity, ctx.reduced());
    const boxes = windowBoxes(host, ctx);
    // Off, nothing of her work is drawn round the windows.
    const outside = outsideBoxes(s, host);
    const ways =
      intensity === "off" ? [] : waysOf(host, boxes, threads, agentEnd, outside, islandEnd);
    drawnWays = ways;
    // A task pointed at in the panel: its threads lit, the others dimmed, if it has any here.
    const lit = s.erisThreadLit;
    const shining = new Set(
      lit ? ways.filter((w) => matches(w.thread, lit)).map((w) => w.thread.id) : [],
    );
    const lookOf = (thread: PlacedThread) => {
      const on = shining.has(thread.id);
      return { lit: on, faint: FAINT[intensity] * (shining.size && !on ? DIMMED : 1) };
    };
    const said = ways.map(
      (w) => `${w.thread.id}>${w.to.x.toFixed(0)},${w.to.y.toFixed(0)}:${w.thread.phase}`,
    );
    const list = said.join(" ");
    if (canvas.dataset.ways !== list) canvas.dataset.ways = list;
    const lights = [...shining].join(" ");
    if (canvas.dataset.lit !== lights) canvas.dataset.lit = lights;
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
      for (const way of ways) drawWay(pen, way, inks, now, reduced, lookOf(way.thread));
      ticked = 0;
      for (const way of ways) {
        const ticks = ticksFor(way, boxes);
        ticked += ticks.length;
        drawTicks(pen, ticks, inks[way.thread.colour]);
      }
      pen.restore();
    }
    if (canvas.dataset.ticks !== String(ticked)) canvas.dataset.ticks = String(ticked);
    // A chip for each thread with a line, while the screen is not shared and chips are on.
    const sharing = !!ctx.attention && !showsOverApps(ctx.attention.now());
    const show = !sharing && chipsOn(settings);
    const screen = { width: host.clientWidth, height: host.clientHeight };
    const labelled = ways.map((w) =>
      w.edge
        ? { ...w, edge: edgeLabel(s.lang, w.thread.name, w.to, screen) }
        : { ...w, edge: undefined },
    );
    const riding = chips.place(labelled, [...boxes.values()], now, reduced, show);
    const drawn = new Set(threads.map((t) => t.id));
    earlier.keep((id) => drawn.has(id));
    drew = ways.length > 0;
    const moves = riding || ways.some((w) => moving(w.thread.phase));
    return moves && !reduced ? undefined : IDLE;
  };

  const off = ctx.ticker.add(draw);
  const offStore = ctx.store.watch(
    // The canvas's zoom and pan move every window with it (ADR 0550).
    (s) => [
      s.erisThreads,
      s.erisOutside,
      s.wm.front,
      s.floats,
      s.erisThreadLit,
      s.zoom,
      s.pan,
      // An island's card moves between the edge of the app and its island (ADR 0800).
      s.islands,
    ],
    () => ctx.ticker.wake(),
  );
  const offShare = ctx.attention?.watch(() => ctx.ticker.wake());
  const offSettings = settings?.onChange?.((keys) => {
    if (touchesThreads(keys)) ctx.ticker.wake();
  });
  // A press on the chip at the screen's edge brings what the way goes to into sight.
  const reveal = (window: string) =>
    void ctx.runtime?.commands?.run("desk.windows.focus", { window })?.catch(() => undefined);
  const offLink = mountThreadLink(host, ctx, () => drawnWays, reveal);
  return () => {
    off();
    offStore();
    offShare?.();
    offSettings?.();
    offLink();
    chips.dispose();
    canvas.remove();
    layer.remove();
  };
}
