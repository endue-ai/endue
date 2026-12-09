/**
 * The agents' profiles floating on the desk (ADR 0460): an agent called up on the agent bar, or in
 * the talk line's list, floats beside its row like Eris floats over the desk, its face, its name
 * and its state's ring (working, or waiting for an answer). A press on a profile makes the talk line
 * go to that agent and opens it with the caret in it; the chosen one is ringed. Its open button, or
 * a double press, opens the agent's window; its close button puts the profile away, and the talk
 * line goes to Eris again if it went there. A profile is dragged anywhere and stays where it was
 * put. While the agent works a star twinkles at its face's corner; with reduced motion it stands
 * still.
 */

import type { Ctx } from "./actions";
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
import type { ShellCtx } from "./context";
import { attr, h, listen } from "./dom";
import { draggable } from "./drag";
import { icon } from "./icons";
import type { AgentFloat, DeskState } from "./state";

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
    floats: s.floats.some((f) => f.view === view) ? s.floats : [...s.floats, { view }],
  }));
  readAgent(ctx, ref);
  if (how.open) openAgent(ctx, ref);
  if (how.talk) openTalk(ctx);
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

  const make = (view: string): Shown => {
    const face = h("button", {
      class: "icon-button agent-float-face",
      type: "button",
    }) as HTMLButtonElement;
    const anchor = h("span", { class: "agent-float-anchor", "data-link-round": "" }, face);
    const name = h("span", { class: "agent-float-name", "aria-hidden": "true" });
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
    const el = h("div", { class: "agent-float", "data-view": view }, anchor, name, open, close);
    const ref = () => agentOfView(view);
    let start: Point = { x: 0, y: 0 };
    const one: Shown = {
      el,
      face,
      name,
      open,
      close,
      off: () => undefined,
    };
    // The drag captures the pointer at the press, so a press on the face clicks the profile itself:
    // heard there, from the face, its name or its keys alike, but not from its two buttons.
    const own = (e: Event) =>
      !(e.target as Element).closest(".agent-float-open, .agent-float-close");
    const offs = [
      listen(el, "click", (e) => {
        if (!own(e)) return;
        chooseTalk(ctx, view);
        openTalk(ctx);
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
        start: () => {
          start = placeOf(one);
        },
        move: (dx, dy) => {
          one.dragged = { x: start.x + dx, y: start.y + dy };
          draw();
        },
        end: (dx, dy) => {
          const b = host().getBoundingClientRect();
          const at = inside({ x: start.x + dx, y: start.y + dy }, b.width, b.height);
          one.dragged = undefined;
          ctx.store.set((s) => ({
            floats: s.floats.map((f) => (f.view === view ? { ...f, at } : f)),
          }));
        },
        cancel: () => {
          one.dragged = undefined;
          draw();
        },
      }),
    ];
    one.off = () => {
      for (const off of offs) off();
    };
    return one;
  };

  const placeOf = (one: Shown): Point => {
    const f = ctx.store.get().floats.find((x) => x.view === one.el.dataset.view);
    return one.dragged ?? f?.at ?? one.spot ?? { x: 96, y: 120 };
  };

  const paint = (s: DeskState, f: AgentFloat, one: Shown, ref: AgentRef) => {
    const label = agentLabel(s, ref);
    const presence = agentPresence(s, ref);
    const chosen = s.talkTo === f.view;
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
    if (one.face.dataset.drawn !== label) {
      one.face.dataset.drawn = label;
      one.face.replaceChildren(agentFace(s, ref, 22));
    }
    attr(one.face, "aria-label", `${ctx.tr("talkToLaunch", { x: label })} · ${word}`);
    attr(one.face, "aria-pressed", String(chosen));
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
      const at = inside(placeOf(one), b.width || window.innerWidth, b.height || window.innerHeight);
      taken.push(at);
      one.el.style.left = `${at.x}px`;
      one.el.style.top = `${at.y}px`;
    }
  };

  draw();
  const offs = [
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
        s.tasks.map((t) => [t.targetAgentId, t.status]),
      ],
      draw,
    ),
    listen(window, "resize", draw),
  ];
  return () => {
    for (const off of offs) off();
    for (const one of shown.values()) one.off();
    layer.remove();
  };
}
