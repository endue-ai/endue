/**
 * The hands' HUD (ADR 0510): while the camera tracks the hands, a card at the bottom right, left of
 * the canvas map and its strip, shows how gesture control reads them. Its picture is the camera as
 * the person sees themselves: the followed hand's bones and joints (strong while control is awake),
 * any other hand faint, the part of the camera that spans the screen marked, and a ring round the
 * palm that fills while an open palm is held to wake control. Under it, the hand's shape and a
 * sentence on what to do. Each gesture that acts, or wakes control, gets a toast over the card: its
 * name and what it did, gone after `TOAST_MS`, said to a screen reader too. The picture is a canvas,
 * so a frame changes no element and wakes none of the page's observers; the card hears no press,
 * and the compositor draws it over the windows (`desk.hands`).
 */
import type { Language } from "@endue-ai/bridge";
import { attr, h } from "../shell/dom";
import type { HandBinding } from "./bindings";
import { type HandsDesk, type HandsWatch, installHands } from "./control";
import { actionText, gestureText, handsText, poseText } from "./copy";
import {
  bindingNameOf,
  type Drawn,
  drawnOf,
  regionOf,
  shapeOf,
  statusOf,
  type Toast,
  toastOf,
} from "./hud-model";
import type { Look } from "./recognizer";
import type { Hand, HandsFrame } from "./types";

/** How long a gesture's toast shows. */
export const TOAST_MS = 1800;
/** The picture of the camera, in CSS pixels: 4:3, as the camera's 640 by 480. */
export const VIEW = { w: 160, h: 120 } as const;
/** The ring round a held palm, in hand sizes (wrist to the middle finger's base), and its bounds
 * in the picture's pixels, so a hand far from the camera keeps a ring that shows. */
const RING = { size: 1.2, min: 12, max: 40 } as const;

export interface HandsHudOptions {
  language(): Language;
  /** A desk command's title, for a toast's "what it did". */
  title(command: string): string | undefined;
  /** Draw on the page's next frame; a test draws at once. */
  schedule?(draw: () => void): void;
}

export interface HandsHud {
  el: HTMLElement;
  watch: HandsWatch;
  dispose(): void;
}

/** What a gesture's binding did, in words. */
export function doesText(
  lang: Language,
  binding: HandBinding | undefined,
  title: (command: string) => string | undefined,
): string {
  if (!binding) return handsText(lang, "hud.unbound");
  const name = bindingNameOf(binding);
  if (name.kind === "hand") return actionText(lang, name.action) ?? name.action;
  if (name.kind === "fill") return handsText(lang, name.key);
  return title(name.id) || name.id;
}

export function mountHandsHud(at: HTMLElement, options: HandsHudOptions): HandsHud {
  const lang = () => options.language();
  const view = h("canvas", { class: "hands-view", "aria-hidden": "true" });
  const shape = h("span", { class: "hands-shape" });
  const status = h("span", { class: "hands-status" });
  const gesture = h("span", { class: "hands-toast-gesture" });
  const does = h("span", { class: "hands-toast-does" });
  const toast = h("p", { class: "hands-toast", role: "status", hidden: true }, gesture, does);
  const el = h(
    "section",
    { class: "hands-hud", hidden: true, "data-awake": "false" },
    toast,
    view,
    h("p", { class: "hands-line" }, shape, status),
  );
  at.append(el);

  let on = false;
  let awake = false;
  let latest: { frame: HandsFrame; look: Look } | undefined;
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule =
    options.schedule ??
    ((draw: () => void) => {
      const win = at.ownerDocument.defaultView;
      if (win?.requestAnimationFrame) win.requestAnimationFrame(draw);
      else setTimeout(draw, 16);
    });

  const say = (node: HTMLElement, text: string) => {
    if (node.textContent !== text) node.textContent = text;
  };
  const words = (look: Look | undefined) => {
    const l = lang();
    attr(el, "aria-label", handsText(l, "title"));
    const now = look ?? { hand: undefined, pose: "none" as const, pair: false, hold: 0 };
    const kind = shapeOf(now);
    say(shape, kind ? poseText(l, kind) : handsText(l, "title"));
    say(status, handsText(l, `hud.${statusOf(now, awake)}` as const));
  };
  const draw = () => {
    queued = false;
    if (!on) return;
    words(latest?.look);
    paint(view, latest, awake);
  };
  const later = () => {
    if (queued) return;
    queued = true;
    schedule(draw);
  };
  const hideToast = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    toast.hidden = true;
  };
  const showToast = (t: Toast) => {
    const l = lang();
    say(gesture, gestureText(l, t.gesture));
    say(does, doesText(l, t.binding, options.title));
    // Shown again from its start, so a second gesture is seen to come.
    toast.hidden = true;
    void toast.offsetWidth;
    toast.hidden = false;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(hideToast, TOAST_MS);
  };

  const watch: HandsWatch = {
    tracking(value) {
      on = value;
      latest = undefined;
      el.hidden = !value;
      if (!value) hideToast();
      else {
        words(undefined);
        later();
      }
    },
    frame(frame, look) {
      if (!on) return;
      latest = { frame, look };
      later();
    },
    gesture(event, binding, act, wasAwake) {
      if (!on) return;
      const t = toastOf(event, binding, act, wasAwake);
      if (t) showToast(t);
    },
    awake(value) {
      awake = value;
      el.dataset.awake = String(value);
      if (on) later();
    },
  };

  return {
    el,
    watch,
    dispose() {
      on = false;
      hideToast();
      el.remove();
    },
  };
}

/** Gesture control with its HUD in `at`: what the shell mounts. Returns the off. */
export function mountHands(
  at: HTMLElement,
  desk: Omit<HandsDesk, "watch"> & Pick<HandsHudOptions, "title">,
): () => void {
  const hud = mountHandsHud(at, { language: desk.language, title: desk.title });
  const off = installHands({ ...desk, watch: hud.watch });
  return () => {
    off();
    hud.dispose();
  };
}

/** The theme's colours the picture draws in, read where the canvas is. */
function colours(canvas: HTMLCanvasElement) {
  const style = canvas.ownerDocument.defaultView?.getComputedStyle(canvas);
  const read = (name: string, fallback: string) => style?.getPropertyValue(name).trim() || fallback;
  return {
    text: read("--desk-text", "currentColor"),
    muted: read("--desk-text-muted", "currentColor"),
    edge: read("--desk-input", "currentColor"),
    on: read("--desk-success", "currentColor"),
    track: read("--desk-border", "currentColor"),
    ring: read("--desk-primary", "currentColor"),
  };
}

/** Draw the camera's picture: the region, every hand, the followed one strong, the held ring. */
function paint(
  canvas: HTMLCanvasElement,
  latest: { frame: HandsFrame; look: Look } | undefined,
  awake: boolean,
): void {
  const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
  const width = Math.round(VIEW.w * ratio);
  const height = Math.round(VIEW.h * ratio);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const g = canvas.getContext?.("2d");
  if (!g) return;
  const c = colours(canvas);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, VIEW.w, VIEW.h);
  const region = regionOf(VIEW.w, VIEW.h);
  g.save();
  g.setLineDash([3, 3]);
  g.lineWidth = 1;
  g.strokeStyle = awake ? c.on : c.edge;
  g.strokeRect(region.x + 0.5, region.y + 0.5, region.w - 1, region.h - 1);
  g.restore();
  if (!latest) return;
  const { frame, look } = latest;
  for (const hand of frame.hands) {
    const followed = hand === look.hand;
    stroke(
      g,
      drawnOf(hand, VIEW.w, VIEW.h),
      followed ? (awake ? c.text : c.muted) : c.track,
      followed,
    );
  }
  if (!awake && look.hold > 0 && look.hand) {
    const palm = drawnOf(look.hand, VIEW.w, VIEW.h).palm;
    if (palm) {
      const r = ringOf(look.hand);
      g.lineWidth = 3;
      g.strokeStyle = c.track;
      g.beginPath();
      g.arc(palm.x, palm.y, r, 0, 2 * Math.PI);
      g.stroke();
      g.strokeStyle = c.ring;
      g.beginPath();
      g.arc(palm.x, palm.y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * look.hold);
      g.stroke();
    }
  }
}

/** The held ring's radius for `hand` in the picture. */
export function ringOf(hand: Hand): number {
  const wrist = hand.points[0];
  const base = hand.points[9];
  const size =
    wrist && base ? Math.hypot((wrist.x - base.x) * VIEW.w, (wrist.y - base.y) * VIEW.h) : 0;
  return Math.min(RING.max, Math.max(RING.min, size * RING.size));
}

function stroke(g: CanvasRenderingContext2D, drawn: Drawn, colour: string, strong: boolean): void {
  g.strokeStyle = colour;
  g.fillStyle = colour;
  g.lineWidth = strong ? 2 : 1;
  g.lineCap = "round";
  g.beginPath();
  for (const [a, b] of drawn.bones) {
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
  }
  g.stroke();
  const r = strong ? 2.5 : 1.5;
  g.beginPath();
  for (const p of drawn.joints) {
    g.moveTo(p.x + r, p.y);
    g.arc(p.x, p.y, r, 0, 2 * Math.PI);
  }
  g.fill();
}
