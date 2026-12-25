/**
 * The links from an agent at work to the windows it looks at (ADR 0460, after ADR 0407's talk line
 * link): a dashed curve from a dot on the agent's face (Eris's orb, or a floating profile) to a
 * ring on the nearest point of each window's border, in the page over the windows, like an errand's
 * thread (`eris/errand-thread.ts`). Eris looks at the windows she uses (`erisWindows`, ADR 0271);
 * an agent at the window its work shows in and the Git and terminal windows on its folder
 * (`agentLooksAt`). A link shows only while its agent works and its window is on the desktop in
 * front; its dashes stand still. It is laid again only after something moved, and its tick never
 * keeps the frame loop running (ADR 0164). In the app the compositor draws the links (ADR 0205):
 * each face only says which windows it looks at (`data-link-windows`). `desk.shell.talk-link` `off`
 * hides them all. While her light threads are shown (ADR 0760), Eris has no link of her own: her
 * thread is the one line from her to each place she works in (ADR 0770).
 */
import { type Box, borderPoint, windowBox } from "../eris/errand-targets";
import type { Point } from "../eris/errand-thread";
import { intensityOf, touchesThreads } from "../eris/threads-settings";
import { desktopId } from "./actions";
import { mountAgentGlow } from "./agent-glow";
import { agentLooksAt, agentOfView } from "./agent-ref";
import type { ShellCtx } from "./context";
import { attr, listen } from "./dom";
import type { DeskState } from "./state";
import { IDLE } from "./ticker";
import { mountWindowFolders } from "./window-folders";

export const LINK = "desk.shell.talk-link";
export type LinkMode = "always" | "hover" | "off";

const SVG = "http://www.w3.org/2000/svg";
/** Room around the curve for the ring and the line's width. */
const ROOM = 8;

export function linkMode(value: unknown): LinkMode {
  return value === "always" || value === "off" ? value : "hover";
}

const middle = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The point on the circle inscribed in `box` that faces `toward`. */
export function roundPoint(box: Box, toward: Point): Point {
  const c = middle(box);
  const r = Math.min(box.w, box.h) / 2;
  const d = Math.hypot(toward.x - c.x, toward.y - c.y);
  if (!d) return { x: c.x, y: c.y - r };
  return { x: c.x + ((toward.x - c.x) / d) * r, y: c.y + ((toward.y - c.y) / d) * r };
}

/** A link's ends: the face's edge facing the window, and the window's border facing that. */
export function linkEnds(face: Box, target: Box, round = true): { from: Point; to: Point } {
  const from = round ? roundPoint(face, middle(target)) : borderPoint(face, middle(target));
  return { from, to: borderPoint(target, from) };
}

/** A point `t` of the way along the link's shallow curve. */
export function bend(from: Point, to: Point, t: number): Point {
  const lift = Math.sin(Math.PI * t) * Math.min(48, Math.hypot(to.x - from.x, to.y - from.y) / 6);
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t - lift };
}

export function linkOf(doc: Document): SVGSVGElement {
  // icon: own: the line to what an agent looks at.
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("class", "talk-link");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, part] of [
    ["path", "talk-link-line"],
    ["circle", "talk-link-dot"],
    ["circle", "talk-link-ring"],
  ] as const) {
    const el = doc.createElementNS(SVG, tag);
    el.setAttribute("class", part);
    svg.append(el);
  }
  return svg;
}

/** Lay `svg` from `from` to `to`; false, and nothing touched, when neither end moved. */
export function shapeLink(svg: SVGSVGElement, from: Point, to: Point): boolean {
  const key = [from.x, from.y, to.x, to.y].map((n) => n.toFixed(1)).join(" ");
  if (svg.dataset.way === key) return false;
  svg.dataset.way = key;
  const peak = bend(from, to, 0.5);
  const xs = [from.x, to.x, peak.x];
  const ys = [from.y, to.y, peak.y];
  const left = Math.min(...xs) - ROOM;
  const top = Math.min(...ys) - ROOM;
  svg.setAttribute("width", (Math.max(...xs) + ROOM - left).toFixed(1));
  svg.setAttribute("height", (Math.max(...ys) + ROOM - top).toFixed(1));
  svg.style.left = `${left.toFixed(1)}px`;
  svg.style.top = `${top.toFixed(1)}px`;
  const at = (p: Point) => `${(p.x - left).toFixed(1)} ${(p.y - top).toFixed(1)}`;
  // A quadratic curve through the peak: its control point lies twice as far off the chord.
  const control = { x: 2 * peak.x - (from.x + to.x) / 2, y: 2 * peak.y - (from.y + to.y) / 2 };
  const [line, dot, ring] = svg.children;
  line?.setAttribute("d", `M${at(from)}Q${at(control)} ${at(to)}`);
  for (const [el, p, r] of [
    [dot, from, 2.5],
    [ring, to, 4],
  ] as const) {
    const [cx, cy] = at(p).split(" ");
    el?.setAttribute("cx", cx ?? "0");
    el?.setAttribute("cy", cy ?? "0");
    el?.setAttribute("r", String(r));
  }
  return true;
}

/** A face that links, and the windows it looks at now. */
export interface Source {
  face: HTMLElement;
  windows: string[];
}

/** The windows Eris uses now, on the desktop in front. */
export function erisLooksAt(s: DeskState): string[] {
  const here = new Set((s.wm.windows[desktopId(s)] ?? []).map((w) => w.id));
  return s.erisWindows.filter((w) => w.glow > 0 && here.has(w.id)).map((w) => w.id);
}

/**
 * Every face on `host` that could link, with what it looks at now (none while it rests); Eris's
 * none while her `threads` show.
 */
export function sourcesOf(
  host: ParentNode,
  s: DeskState,
  mode: LinkMode,
  threads = false,
): Source[] {
  const sources: Source[] = [];
  const eris = host.querySelector<HTMLElement>(".eris");
  const anchor = eris?.querySelector<HTMLElement>(".eris-anchor");
  if (eris && anchor) {
    const out = !eris.classList.contains("is-resting") && !threads;
    sources.push({ face: anchor, windows: mode !== "off" && out ? erisLooksAt(s) : [] });
  }
  for (const float of host.querySelectorAll<HTMLElement>(".agent-float[data-view]")) {
    const face = float.querySelector<HTMLElement>(".agent-float-anchor");
    const ref = agentOfView(float.dataset.view);
    if (face && ref) sources.push({ face, windows: mode !== "off" ? agentLooksAt(s, ref) : [] });
  }
  return sources;
}

/** Mount the links on `host` (the shell). */
export function mountAgentLinks(host: HTMLElement, ctx: ShellCtx) {
  const doc = host.ownerDocument;
  const native = doc.documentElement.classList.contains("desk-compositor");
  const settings = ctx.runtime.settings;
  /** The page's own links, by face and window. */
  const drawn = new Map<string, SVGSVGElement>();
  /** Keep laying them until then: a face that comes out or a window that opens moves a while. */
  let until = 0;
  const lay = () => {
    const s = ctx.store.get();
    const threads = intensityOf(settings) !== "off";
    const sources = sourcesOf(host, s, linkMode(settings.get(LINK, "hover")), threads);
    if (native) {
      // The compositor measures each face and draws its windows every frame (ADR 0205).
      for (const { face, windows } of sources) {
        attr(face, "data-link-round", "");
        attr(face, "data-link-windows", windows.length ? windows.join(" ") : null);
      }
      return;
    }
    const f = host.getBoundingClientRect();
    const wanted = new Set<string>();
    for (const { face, windows } of sources) {
      if (!windows.length || !face.getClientRects().length) continue;
      const r = face.getBoundingClientRect();
      const box = { x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height };
      for (const id of windows) {
        const target = windowBox(host, id, ctx);
        if (!target) continue;
        // By agent and window, so a profile put away leaves the others' links as they are.
        const key = `${face.closest("[data-view]")?.getAttribute("data-view") ?? "eris"} ${id}`;
        wanted.add(key);
        let svg = drawn.get(key);
        if (!svg) {
          svg = linkOf(doc);
          svg.dataset.strength = "full";
          drawn.set(key, svg);
          host.append(svg);
        }
        const { from, to } = linkEnds(box, target);
        shapeLink(svg, from, to);
      }
    }
    for (const [key, svg] of drawn) {
      if (wanted.has(key)) continue;
      svg.remove();
      drawn.delete(key);
    }
  };
  const tick = (now: number) => {
    lay();
    return now < until ? undefined : IDLE;
  };
  const draw = () => {
    lay();
    until = ctx.ticker.now() + 600;
    if (!native) ctx.ticker.wake();
  };
  const offs = [
    // What the Git and terminal windows show, so an agent at work points at its own (JN-06).
    mountWindowFolders(ctx),
    // The windows the agents at work use glow in their colour (ADR 0775).
    mountAgentGlow(ctx),
    ctx.store.watch(
      (s) => [
        s.wm,
        s.pan,
        s.desktop,
        s.erisWindows.map((w) => [w.id, w.glow > 0]),
        s.eris.state,
        s.floats,
        s.localRuns.map((r) => [r.agent, r.state]),
        s.windowFolders,
        s.tasks.map((t) => [t.targetAgentId, t.status]),
        s.endue.conversations.map((c) => [c.agentId, c.activity]),
      ],
      // The faces draw in the same change: lay the links after them.
      () => queueMicrotask(draw),
    ),
    settings.onChange((keys) => {
      if (keys.includes(LINK) || touchesThreads(keys)) draw();
    }),
  ];
  if (!native) {
    offs.push(ctx.ticker.add(tick), listen(window, "resize", draw));
    if (ctx.held) offs.push(ctx.held.onChange(() => ctx.ticker.wake()));
  }
  draw();
  return () => {
    for (const off of offs) off();
    for (const svg of drawn.values()) svg.remove();
    for (const { face } of sourcesOf(host, ctx.store.get(), "off"))
      face.removeAttribute("data-link-windows");
  };
}
