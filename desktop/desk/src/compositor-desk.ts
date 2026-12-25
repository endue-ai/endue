// The page's report (#81, ADR 0151, ADR 0160): the CEF shell's compositor draws every window from the
// window manager (crates/desk-wm), which holds the desk (#83). Whenever what only the page knows
// changed it sends `compositor_desk`: each app surface's document, load count and state with what
// its window says while it has no live page (the runtime's surface pages, never a frame here), the
// places of the system layer's own app surfaces (overlays, the dock) and parts, the titles of the
// shell's own views, the top chips' edges and the live budget's settings, the words of what the
// compositor draws itself (placeholders, the spread, the canvas map), whether the map is folded and
// how wide (#54), each view's icon, which it draws in the map's windows (ADR 0273), the windows
// Eris is at, which glow (ADR 0271), whether a light may run round the rim of one she uses (ADR
// 0760), each agent's links to the windows it looks at (ADR 0460), the windows a sweep picked, which
// it rings (ADR 0565), and the window manager's seam (ADR 0153): the last desk desk-wm published
// that the page took and the window the page lays out where a gesture holds it (`compositor-wm.ts`).
// The page itself draws only its system layer and its own views; `compositor.css` leaves the rest
// to the compositor. It looks on every frame while the desk changes, and stops after `QUIET` frames that
// changed nothing (ADR 0164): a change to the page (`BRIEF` frames, unless the report shows it), a
// new size, the compositor's word (`wake`) or a look every `SAFETY_MS` start it again, so a desk at
// rest runs no frame loop here.
import { type Language, messageText } from "@endue-ai/bridge";
import type { Desk, RemotePages, RemoteSurface } from "@endue-ai/runtime";
import {
  intensityOf,
  movesAt,
  showsOverApps,
  spreadCopy,
  viewIcons,
  viewTitles,
} from "@endue-ai/runtime";
import * as catalogs from "./catalogs";
import { type PartReport, systemParts, type TalkLinkReport } from "./compositor-system";

export type FrameState = "live" | "asleep" | "late" | "stopped";

/** What a window says where its app has no live frame. */
export interface Card {
  title: string;
  line: string;
  actions: string[];
}

/** One app surface's frame, as `compositor_window/report.rs` reads it. */
export interface FrameReport {
  app: string;
  host: string;
  src: string;
  loads: number;
  state: FrameState;
  card?: Card;
  /** A surface of the page's own system layer (an overlay, an edge bar): where the page puts it. */
  place?: Place;
}

/**
 * Where the page lays a surface of its system layer out, in CSS pixels, whether it shows, and its
 * layer: an edge bar lies under the system layer's own parts (`edge`), an overlay over them; `z`
 * stacks it in its layer as the page does (an overlay shown later is raised above the others).
 */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  shown: boolean;
  layer: "edge" | "overlay";
  z: number;
}

export interface DeskReport {
  seq: number;
  width: number;
  height: number;
  frames: FrameReport[];
  /** The parts of the system layer the page shows, drawn whole above every window (ADR 0160). */
  parts: PartReport[];
  titles: Record<string, string>;
  /** Each view's icon as SVG path data, what the compositor draws in the map's windows (ADR 0273). */
  icons: Record<string, string>;
  top: { left?: number; right?: number };
  budget: { live: number; afterMs: number };
  copy: {
    crashed: string;
    loading: string;
    /** The spread's words and the canvas map's, which the compositor draws (#54). */
    spread: Record<string, string>;
    map: { label: string; show: string; fold: string };
  };
  /** The canvas map folded to its button and its width once resized, as the session keeps them;
   * gone with the strip under it while a window fills the app, `shift` pixels toward the edge or
   * `away` (ADR 0221, ADR 0253, ADR 0273). */
  map: { folded: boolean; width?: number; shift?: number; away?: true };
  /**
   * The windows Eris looks at or uses now, each with how brightly its frame glows, 0 to 1: the
   * compositor draws the glow around the window where it is (ADR 0271). Then the windows an agent
   * at work uses, `by` an agent, which glow in the agents' colour where hers glow in her gold; a
   * window both use is hers (ADR 0775).
   */
  lit: { window: string; level: number; by?: "agent" }[];
  /**
   * The light may run round the rim of a window she uses (ADR 0760): only at `rich` (ADR 0767),
   * never under reduced motion, nor while the screen is shared and her marks are hidden (ADR 0632).
   * Absent, none runs and the compositor asks no frame for it.
   */
  light?: true;
  /**
   * Each agent at work's links to the windows it looks at, from its face (ADR 0460): the compositor
   * draws each to its window where it draws it. None, while no agent looks at a window.
   */
  talkLinks?: TalkLinkReport[];
  /**
   * The windows a sweep picked on the desktop in front (ADR 0565): the compositor rings each where
   * it draws it, in the frame that draws the window there, so a zoom or a pan never leaves the ring
   * behind as the page's own did. None, while nothing is picked.
   */
  picked?: string[];
  /** The last desk desk-wm published that the page took. */
  applied: number;
  /** The window the page lays out where desk-wm's gesture holds it. */
  held?: Held;
}

/** Where the page lays a held window out, in CSS pixels. */
export interface Held {
  window: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the window manager's seam adds to each report. */
export interface WmState {
  applied: number;
  held?: Held;
}

/** A running report: stop it, or send what changed now. */
export type CompositorDesk = (() => void) & {
  flush(): number;
  /** Something the report reads changed outside the page: look on every frame again. */
  wake(): void;
};

/** The words of what the compositor draws itself, read again only for another language. */
function copies(): (lang: Language) => DeskReport["copy"] {
  let spoken: Language | undefined;
  let copy: DeskReport["copy"];
  return (lang) => {
    if (lang === spoken) return copy;
    const say = (key: string) => messageText(catalogs, lang, `desk.compositor.${key}`);
    spoken = lang;
    copy = {
      crashed: say("crashed"),
      loading: say("loading"),
      map: { label: say("mapLabel"), show: say("mapShow"), fold: say("mapFold") },
      spread: spreadCopy(lang),
    };
    return copy;
  };
}

const texts = (root: Element | null, selector: string) =>
  [...(root?.querySelectorAll(selector) ?? [])].map((el) => el.textContent?.trim() ?? "");

/** What the page shows over or instead of a frame: a placeholder, or Not responding. */
export function cardOf(section: Element | null, state: FrameState): Card | undefined {
  if (!section || state === "live") return undefined;
  if (state === "late") {
    const asking = section.querySelector(".desk-not-responding");
    if (!asking) return undefined;
    const [title = "", line = ""] = texts(asking, "p");
    return { title, line, actions: texts(asking, "button") };
  }
  const stand = section.querySelector(".desk-surface-placeholder");
  if (!stand) return undefined;
  const [title = "", line = ""] = texts(stand, "p");
  return { title, line, actions: texts(stand, "button") };
}

/** A window's app the runtime made no surface for yet: nothing to show. */
const NONE = { host: "", src: "", loads: 0 };

/** Where the page lays out a surface of its own system layer, from its place's box. */
function placeOf(p: Pick<RemoteSurface, "view" | "away">): Place {
  const section = p.view.closest<HTMLElement>("[data-surface]");
  const r = p.view.getBoundingClientRect();
  return {
    x: r.x,
    y: r.y,
    width: p.view.clientWidth,
    height: p.view.clientHeight,
    shown: !p.away && p.view.isConnected && !section?.closest("[hidden]"),
    layer: section?.classList.contains("desk-surface--overlay") ? "overlay" : "edge",
    z: Number(section?.style.zIndex) || 0,
  };
}

/** A `--chrome-*` inset of the windows' layer in pixels, if it is measured. */
function inset(layer: HTMLElement | null, name: string): number | undefined {
  const value = Number.parseFloat(layer?.style.getPropertyValue(name) ?? "");
  return Number.isFinite(value) ? value : undefined;
}

/**
 * The canvas map goes with the strip under it while a window fills the whole app (ADR 0221, ADR
 * 0253, `shell/away.ts`): how far the strip has slid toward the edge now, and whether it is out, so
 * map and strip move as one. A page with no strip of its own (an app holds the dock's role) has
 * the map go with the right rail, as it did.
 */
function mapAway(doc: Document): { shift?: number; away?: true } {
  const part =
    doc.querySelector<HTMLElement>(".map-strip:not([data-role-yielded])") ??
    doc.querySelector<HTMLElement>(".rail");
  const style = part?.dataset.away === "right" && doc.defaultView?.getComputedStyle(part);
  if (!part || !style) return {};
  const shift = Math.round(Number.parseFloat(style.translate) || 0);
  const away = part.classList.contains("is-out") && style.visibility === "hidden";
  return { ...(shift ? { shift } : {}), ...(away ? { away: true as const } : {}) };
}

/** Frames in a row that changed nothing, after which the page stops looking every frame. */
const QUIET = 30;
/** The same after a change to the page alone: most (a text, an attribute) the report shows nothing of. */
const BRIEF = 3;
/** How often the page looks while it does not look every frame: for what no event says. */
const SAFETY_MS = 1000;

/** Whether a CSS transition or animation that ends is under way: it moves a part of the page with no
 * change to the page that says so. One with no end would keep the page looking for good. */
/** The windows lit for her work, then those an agent at work uses that she is not at (ADR 0775). */
function litOf(s: ReturnType<Desk["store"]["get"]>): DeskReport["lit"] {
  const hers = new Set(s.erisWindows.map((w) => w.id));
  const agents = (s.agentWindows ?? []).filter((w) => !hers.has(w.id));
  return [
    ...s.erisWindows.map(({ id, glow }) => ({ window: id, level: glow })),
    ...agents.map(({ id, glow }) => ({ window: id, level: glow, by: "agent" as const })),
  ];
}

/** The windows a sweep picked that are on the desktop in front, in the selection's order. */
function pickedOf(s: ReturnType<Desk["store"]["get"]>): string[] {
  const here = new Set(s.wm.front.map((w) => w.id));
  return s.sweep.selected.filter((id) => here.has(id));
}

/** Whether the light may run round a rim she uses: see `DeskReport.light`. */
export function lightRuns(desk: Pick<Desk, "runtime"> & Partial<Pick<Desk, "attention">>): boolean {
  const reduced = desk.runtime.theme?.().reducedMotion === true;
  const sharing = !!desk.attention && !showsOverApps(desk.attention.now());
  return movesAt(intensityOf(desk.runtime.settings), reduced) && !sharing;
}

/** Whether something is on its way. An endless animation is no reason to look, nor is one that a scroll
 * drives, as the line under a dialog's head: it runs for as long as the dialog is there, and its end is
 * a part of the scroll, not a time. */
function moving(doc: Document): boolean {
  return (doc.getAnimations?.() ?? []).some(({ playState, effect }) => {
    const end = playState === "running" ? effect?.getComputedTiming().endTime : undefined;
    return typeof end === "number" && end !== Infinity;
  });
}

/** Send the desk through `send` whenever it changes; returns the function that stops. */
export function startCompositorDesk(
  win: Window,
  desk: Pick<Desk, "store" | "runtime"> & Partial<Pick<Desk, "attention">>,
  pages: Pick<RemotePages, "list">,
  send: (report: DeskReport) => void,
  wm: () => WmState = () => ({ applied: 0 }),
): CompositorDesk {
  const doc = win.document;
  doc.documentElement.classList.add("desk-compositor");
  const { frames, settings } = desk.runtime;
  const copyIn = copies();
  let seq = 0;
  let sent = "";
  let frame = 0;
  const stateOf = (id: string): FrameState => {
    const said = frames.state(id);
    if (said === "stopped") return "stopped";
    if (frames.asleep(id)) return "asleep";
    return said === "late" ? "late" : "live";
  };
  const report = () => {
    const s = desk.store.get();
    const held = new Set(s.adopted.map((a) => a.id));
    const surfaces = new Map(pages.list().map((p) => [p.id, p]));
    const reports: FrameReport[] = [];
    // Every window the runtime handed over, its page's state with it: one whose surface the runtime
    // has not made yet has no document, and the shell makes its surface once it has.
    for (const { id: app } of s.adopted) {
      const p = surfaces.get(app);
      const known = p ? { host: p.host, src: p.src, loads: p.loads } : NONE;
      const state = stateOf(app);
      // The runtime's own section (its window is named after it too, in a slot).
      const section = doc.querySelector(`.desk-surface[data-surface="${app}"]`);
      const card = cardOf(section, state);
      reports.push({ app, ...known, state, ...(card ? { card } : {}) });
    }
    // The surfaces the page lays out itself, outside every window: overlays and edge bars.
    for (const p of surfaces.values()) {
      if (held.has(p.id) || !p.host) continue;
      const known = { host: p.host, src: p.src, loads: p.loads };
      reports.push({ app: p.id, ...known, state: stateOf(p.id), place: placeOf(p) });
    }
    const layer = doc.querySelector<HTMLElement>(".surfaces");
    const left = inset(layer, "--chrome-left");
    const right = inset(layer, "--chrome-right");
    const live = settings.get<unknown>("desk.surfaces.live", 8);
    const after = settings.get<unknown>("desk.display.unload-after", 300);
    const { parts, talkLinks } = systemParts(doc);
    const picked = pickedOf(s);
    const body = {
      width: win.innerWidth,
      height: win.innerHeight,
      frames: reports,
      parts,
      ...(talkLinks.length ? { talkLinks } : {}),
      titles: viewTitles(desk.store),
      icons: viewIcons(desk.store),
      top: { ...(left === undefined ? {} : { left }), ...(right === undefined ? {} : { right }) },
      budget: {
        live: typeof live === "number" && live >= 0 ? Math.floor(live) : 8,
        afterMs: typeof after === "number" && after >= 0 ? after * 1000 : 0,
      },
      // The desk's language now: the page starts in the OS's, before the settings are read.
      copy: copyIn(s.lang),
      map: {
        folded: s.mapFolded,
        ...(s.mapWidth === null ? {} : { width: s.mapWidth }),
        ...mapAway(doc),
      },
      lit: litOf(s),
      ...(lightRuns(desk) ? { light: true as const } : {}),
      ...(picked.length ? { picked } : {}),
      ...wm(),
    };
    const json = JSON.stringify(body);
    if (json === sent) return seq;
    sent = json;
    send({ seq: ++seq, ...body });
    return seq;
  };
  // How many more frames to look at, if they change nothing.
  let left = QUIET;
  const look = () => {
    frame = 0;
    const before = seq;
    report();
    left = seq === before ? left - 1 : QUIET;
    if (left > 0 || moving(doc)) frame = win.requestAnimationFrame(look);
  };
  const lookAt = (frames: number) => {
    left = Math.max(left, frames);
    if (!frame) frame = win.requestAnimationFrame(look);
  };
  const wake = () => lookAt(QUIET);
  frame = win.requestAnimationFrame(look);
  const changes = new MutationObserver(() => lookAt(BRIEF));
  changes.observe(doc.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  win.addEventListener("resize", wake);
  // A window's glow, a sweep's ring or the language of the compositor's words need change nothing in
  // the page.
  const offLit = desk.store.watch(
    (s) => [s.lang, s.erisWindows, s.agentWindows, s.sweep.selected],
    wake,
  );
  // Sharing the screen starts or ends: the light stops, or may run again.
  const offRoom = desk.attention?.watch(wake);
  const safety = win.setInterval(() => {
    const before = seq;
    report();
    if (seq !== before) wake();
  }, SAFETY_MS);
  const stop = () => {
    win.cancelAnimationFrame(frame);
    changes.disconnect();
    win.removeEventListener("resize", wake);
    win.clearInterval(safety);
    offLit();
    offRoom?.();
    doc.documentElement.classList.remove("desk-compositor");
  };
  return Object.assign(stop, { flush: report, wake });
}
