/**
 * The agents' profiles floating on the desk (ADR 0460): an agent called up on the agent bar, or in
 * the talk line's list, floats beside its row like Eris floats over the desk, its face, its name
 * and its state's ring (working, or waiting for an answer). A press on a profile, or on the agent
 * in the bar, makes the talk line go to that agent and opens it with the caret in it, and opens no
 * window (ADR 0793); the chosen one is ringed. An agent the line cannot hand a line (ADR 0729)
 * opens its window on a press instead. The bubble of what it answered, its open button, or a
 * double press, opens the agent's window; its close button puts the profile away, and the talk
 * line goes to Eris again if it went there. A profile is dragged anywhere and stays where it was
 * put. While the agent works a star twinkles at its face's corner; with reduced motion it stands
 * still. Profiles a sweep or a plain drag on the desk picked (ADR 0565) are marked and move as one:
 * a drag on one takes the others, and the selected windows too, through the window manager's
 * group, whose held window the profiles follow (`sweep/group.ts`). While Eris has handed an agent
 * work, its profile floats too, and goes when that work ends, unless the person took it up
 * (`agent-raised.ts`, ADR 0766).
 */

import { showsOverApps } from "../attention/state";
import { away, type Distance, floatGrab, watchGroupMove } from "../sweep/group";
import type { Ctx } from "./actions";
import { floatGist, owned, raisedFloats } from "./agent-raised";
import {
  type AgentRef,
  agentFace,
  agentLabel,
  agentOfView,
  agentPresence,
  knownAgent,
  openAgent,
  readAgent,
} from "./agent-ref";
import { mountAgentSaid } from "./agent-said-mount";
import type { ShellCtx } from "./context";
import { attr, h, listen } from "./dom";
import { draggable } from "./drag";
import { icon } from "./icons";
import type { AgentFloat, DeskState } from "./state";
import { canTake, currentAddress } from "./talk-address";

/** A profile's box: its face, and its name under it. */
export const FLOAT = { w: 96, h: 76, face: 44 };
/** How far beside its row on the agent bar a profile first floats, and how far apart two stand. */
const BESIDE = 24;
const APART = 64;
/** Kept this far inside the shell. */
const MARGIN = 8;

/** How a call goes: also open the agent's window (the bar's press), or the talk line (a press). */
export interface Call {
  open?: boolean;
  talk?: boolean;
}

/** The talk line, open with the caret in it. */
export function openTalk(ctx: Pick<Ctx, "store">): void {
  ctx.store.set((s) => ({ composer: { ...s.composer, open: true } }));
  (document.getElementById("composer-input") as HTMLInputElement | null)?.focus();
}

/** Float agent `view`'s profile if it is not floating yet, and make the talk line go to it. */
export function callAgent(ctx: Ctx, view: string, how: Call = {}): void {
  const ref = agentOfView(view);
  if (!ref) return;
  ctx.store.set((s) => ({
    talkTo: view,
    // Called up, a profile raised for handed work is the person's: it stays.
    floats: s.floats.some((f) => f.view === view)
      ? s.floats.map((f) => (f.view === view ? owned(f) : f))
      : [...s.floats, { view }],
  }));
  readAgent(ctx, ref);
  if (how.open) openAgent(ctx, ref);
  if (how.talk) openTalk(ctx);
}

/**
 * A press on an agent in the agent bar or its list (ADR 0793): its profile floats and the talk line
 * goes to it, open with the caret in it, and no window opens. Its window comes up from the bubble
 * of what it answered, its open button or a double press. An agent the talk line cannot hand a line
 * (ADR 0729) is written to in its window, so that opens.
 */
export function pressAgent(ctx: Ctx, view: string): void {
  const ref = agentOfView(view);
  if (!ref) return;
  callAgent(ctx, view, canTake(ref) ? { talk: true } : { open: true });
}

/** The talk line goes to `view`'s agent, or to Eris for null. */
export function chooseTalk(ctx: Pick<Ctx, "store">, view: string | null): void {
  ctx.store.set({ talkTo: view });
}

/** Put a profile away; the talk line goes to Eris if it went to that agent. */
export function putAway(ctx: Pick<Ctx, "store">, view: string): void {
  ctx.store.set((s) => ({
    floats: s.floats.filter((f) => f.view !== view),
    ...(s.talkTo === view ? { talkTo: null } : {}),
  }));
}

/** Where a profile with no place of its own first floats: beside its row, below any it would hide. */
export function spotOf(row: DOMRect | undefined, host: DOMRect, taken: readonly Point[]): Point {
  let at = row
    ? { x: row.right - host.left + BESIDE, y: row.top - host.top + row.height / 2 - FLOAT.face / 2 }
    : { x: 96, y: 120 };
  while (taken.some((p) => Math.abs(p.x - at.x) < APART && Math.abs(p.y - at.y) < APART))
    at = { x: at.x, y: at.y + APART };
  return at;
}

interface Point {
  x: number;
  y: number;
}

/** `at` kept inside a host of `w` × `h`. */
export function inside(at: Point, w: number, h: number): Point {
  return {
    x: Math.round(Math.max(MARGIN, Math.min(at.x, w - FLOAT.w - MARGIN))),
    y: Math.round(Math.max(MARGIN, Math.min(at.y, h - FLOAT.h - MARGIN))),
  };
}

/** The bar's row of an agent, where its profile first floats from. */
function rowOf(host: HTMLElement, ref: AgentRef): Element | null {
  const key = CSS.escape(ref.id);
  const attr =
    ref.kind === "local"
      ? "data-local-agent"
      : ref.kind === "endue"
        ? "data-endue-agent"
        : "data-agent";
  return host.querySelector(`.sidebar [${attr}="${key}"]`);
}

interface Shown {
  el: HTMLElement;
  face: HTMLButtonElement;
  name: HTMLElement;
  /** What its handed work does now (JN-02). */
  gist: HTMLElement;
  open: HTMLButtonElement;
  close: HTMLButtonElement;
  /** Its place while no drag put it anywhere; where a drag is under way, that place. */
  spot?: Point;
  dragged?: Point;
  off: () => void;
}

export function mountAgentFloats(root: HTMLElement, ctx: ShellCtx): () => void {
  const layer = h("div", { class: "agent-floats", role: "group" });
  root.append(layer);
  const shown = new Map<string, Shown>();
  const host = () => (root.closest(".shell") as HTMLElement | null) ?? root;
  /** How far the selection is moved while the window manager moves it as one. */
  let moved: Distance | undefined;
  const picked = (view: string) => ctx.store.get().sweep.floats.includes(view);
  /** What a drag on `view` takes: every picked profile when it is one, else itself. */
  const takes = (view: string) =>
    picked(view) ? ctx.store.get().sweep.floats.filter((v) => shown.has(v)) : [view];
  /** Keep each of `views` at its place plus `d`, inside the shell. */
  const keep = (places: Map<string, Point>, dx: number, dy: number) => {
    const b = host().getBoundingClientRect();
    ctx.store.set((s) => ({
      floats: s.floats.map((f) => {
        const p = places.get(f.view);
        return p ? { ...owned(f), at: inside({ x: p.x + dx, y: p.y + dy }, b.width, b.height) } : f;
      }),
    }));
  };

  const make = (view: string): Shown => {
    const face = h("button", {
      class: "icon-button agent-float-face",
      type: "button",
    }) as HTMLButtonElement;
    const anchor = h("span", { class: "agent-float-anchor", "data-link-round": "" }, face);
    const name = h("span", { class: "agent-float-name", "aria-hidden": "true" });
    const gist = h("span", { class: "agent-float-gist", "aria-hidden": "true", hidden: true });
    const open = h(
      "button",
      { class: "icon-button agent-float-open", type: "button" },
      icon("pop-out", 12),
    ) as HTMLButtonElement;
    const close = h(
      "button",
      { class: "icon-button agent-float-close", type: "button" },
      icon("close", 12),
    ) as HTMLButtonElement;
    const el = h(
      "div",
      { class: "agent-float", "data-view": view },
      anchor,
      name,
      gist,
      open,
      close,
    );
    const ref = () => agentOfView(view);
    /** Where each profile the drag takes started; none while the window manager moves them. */
    let starts = new Map<string, Point>();
    let grabbed = false;
    const one: Shown = {
      el,
      face,
      name,
      gist,
      open,
      close,
      off: () => undefined,
    };
    // The drag captures the pointer at the press, so a press on the face clicks the profile itself:
    // heard there, from the face, its name or its keys alike, but not from its two buttons or the
    // bubble of what it answered (`agent-said.ts`).
    const own = (e: Event) =>
      !(e.target as Element).closest(".agent-float-open, .agent-float-close, .agent-float-said");
    const offs = [
      listen(el, "click", (e) => {
        if (!own(e)) return;
        // An agent the talk line cannot hand a line (ADR 0729) is written to in its window.
        const r = ref();
        if (r && !canTake(r)) openAgent(ctx, r);
        else {
          chooseTalk(ctx, view);
          openTalk(ctx);
        }
      }),
      listen(el, "dblclick", (e) => {
        const r = ref();
        if (r && own(e)) openAgent(ctx, r);
      }),
      listen(open, "click", () => {
        const r = ref();
        if (r) openAgent(ctx, r);
      }),
      listen(close, "click", () => putAway(ctx, view)),
      draggable(el, {
        accept: own,
        // Picked with windows, the window manager moves the windows and the profiles follow.
        press: (e) => {
          const grab = picked(view) ? floatGrab(ctx.store.get()) : undefined;
          grabbed = grab !== undefined;
          if (grab) ctx.wm.grab(grab, { x: e.clientX, y: e.clientY });
        },
        start: () => {
          const all = grabbed ? [] : takes(view);
          starts = new Map(all.flatMap((v) => (shown.has(v) ? [[v, placeOf(v)]] : [])));
        },
        move: (dx, dy) => {
          for (const [v, p] of starts) {
            const other = shown.get(v);
            if (other) other.dragged = { x: p.x + dx, y: p.y + dy };
          }
          draw();
        },
        end: (dx, dy) => {
          for (const v of starts.keys()) (shown.get(v) as Shown).dragged = undefined;
          if (starts.size > 0) keep(starts, dx, dy);
          starts = new Map();
        },
        cancel: () => {
          for (const v of starts.keys()) (shown.get(v) as Shown).dragged = undefined;
          starts = new Map();
          draw();
        },
      }),
    ];
    one.off = () => {
      for (const off of offs) off();
    };
    return one;
  };

  /** Profile `view`'s place: where a drag has it, where it was put, or where it first floated. */
  const placeOf = (view: string): Point => {
    const one = shown.get(view);
    const f = ctx.store.get().floats.find((x) => x.view === view);
    return one?.dragged ?? f?.at ?? one?.spot ?? { x: 96, y: 120 };
  };

  const paint = (s: DeskState, f: AgentFloat, one: Shown, ref: AgentRef) => {
    const label = agentLabel(s, ref);
    const presence = agentPresence(s, ref);
    const now = currentAddress(s);
    const chosen = now.kind === "agent" && now.view === f.view;
    const takes = canTake(ref);
    const word = ctx.tr(
      presence === "working"
        ? "agentWorking"
        : presence === "waiting"
          ? "agentWaiting"
          : "agentIdle",
    );
    attr(one.el, "data-kind", ref.kind);
    attr(one.el, "data-presence", presence);
    attr(one.el, "data-chosen", chosen ? "" : null);
    attr(one.el, "data-picked", s.sweep.floats.includes(f.view) ? "" : null);
    if (one.face.dataset.drawn !== label) {
      one.face.dataset.drawn = label;
      one.face.replaceChildren(agentFace(s, ref, 22));
    }
    const press = ctx.tr(takes ? "talkToLaunch" : "floatOpen", { x: label });
    // What its handed work does now, but not while the screen is shared (ADR 0632).
    const sharing = !!ctx.attention && !showsOverApps(ctx.attention.now());
    const doing = sharing ? undefined : floatGist(s, f.view);
    if (one.gist.textContent !== (doing ?? "")) one.gist.textContent = doing ?? "";
    one.gist.hidden = !doing;
    attr(one.face, "aria-label", `${press} · ${doing ?? word}`);
    attr(one.face, "aria-pressed", takes ? String(chosen) : null);
    one.name.textContent = label;
    attr(one.open, "aria-label", ctx.tr("floatOpen", { x: label }));
    attr(one.close, "aria-label", ctx.tr("floatClose", { x: label }));
  };

  const draw = () => {
    const s = ctx.store.get();
    const b = host().getBoundingClientRect();
    const root = host();
    attr(layer, "aria-label", ctx.tr("floatsLabel"));
    const wanted = s.floats.filter((f) => {
      const ref = agentOfView(f.view);
      return ref && knownAgent(s, ref);
    });
    // No empty group for assistive tech while nothing floats.
    layer.hidden = wanted.length === 0;
    for (const [view, one] of shown) {
      if (wanted.some((f) => f.view === view)) continue;
      one.off();
      one.el.remove();
      shown.delete(view);
    }
    const taken: Point[] = [];
    for (const f of wanted) {
      const ref = agentOfView(f.view) as AgentRef;
      let one = shown.get(f.view);
      if (!one) {
        one = make(f.view);
        shown.set(f.view, one);
        layer.append(one.el);
      }
      if (!f.at && !one.spot)
        one.spot = spotOf(rowOf(root, ref)?.getBoundingClientRect(), b, taken);
      paint(s, f, one, ref);
      const goes = moved && s.sweep.floats.includes(f.view) ? moved : undefined;
      const at = inside(
        away(placeOf(f.view), goes),
        b.width || window.innerWidth,
        b.height || window.innerHeight,
      );
      taken.push(at);
      one.el.style.left = `${at.x}px`;
      one.el.style.top = `${at.y}px`;
    }
  };

  draw();
  const raise = () => {
    const floats = raisedFloats(ctx.store.get());
    if (floats) ctx.store.set({ floats });
  };
  raise();
  const offs = [
    // Her threads to agents raise their faces too, with what each answered (ADR 0770).
    ctx.store.watch(
      (s) => [s.helpers.map((r) => [r.source, r.agent, r.state]), s.erisThreads],
      raise,
    ),
    mountAgentSaid(layer, ctx),
    ctx.store.watch(
      (s) => [
        s.floats,
        s.talkTo,
        s.lang,
        s.localAgents,
        s.agents,
        s.endue.agents,
        s.endue.pictures,
        s.endue.conversations.map((c) => [c.agentId, c.activity]),
        s.localRuns.map((r) => [r.agent, r.state]),
        s.agentSends.map((x) => [x.view, x.state]),
        s.localSteps,
        s.helpers.map((r) => [r.agent, r.state, r.runId]),
        s.tasks.map((t) => [t.targetAgentId, t.status]),
        s.sweep.floats,
      ],
      draw,
    ),
    listen(window, "resize", draw),
    ...(ctx.attention ? [ctx.attention.watch(draw)] : []),
  ];
  // The picked profiles go with the selected windows the window manager moves as one, and stay
  // where the drop leaves them.
  if (ctx.held)
    offs.push(
      watchGroupMove(ctx, {
        moved: (d) => {
          moved = d;
          draw();
        },
        landed: (d) => {
          const views = ctx.store.get().sweep.floats.filter((v) => shown.has(v));
          if (d) keep(new Map(views.map((v) => [v, placeOf(v)])), d.dx, d.dy);
        },
      }),
    );
  return () => {
    for (const off of offs) off();
    for (const one of shown.values()) one.off();
    layer.remove();
  };
}
