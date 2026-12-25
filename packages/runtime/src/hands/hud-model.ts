/**
 * What the hands' HUD shows (hud.ts), without a page: the bones and joints of a hand in the HUD's
 * picture of the camera, the sentence under it, and the toast a gesture gets. The picture is the
 * camera as the person sees themselves (the points come mirrored), with the part of it that spans
 * the screen (the recogniser's region) marked, so a hand outside it is seen to be outside.
 */

import { HAND_ACTIONS, type HandAction, type HandBinding } from "./bindings";
import type { Act } from "./control";
import type { Pose } from "./poses";
import type { Look } from "./recognizer";
import { REGION } from "./recognizer";
import type { GestureEvent, Hand, HandPoint } from "./types";

/** A joint is drawn only when the tracker is this sure of it, as the recogniser reads it. */
export const SURE = 0.3;

/** Each bone of a hand, joint to joint: the thumb, each finger from its base, the palm's edge. */
export const BONES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [9, 10],
  [10, 11],
  [11, 12],
  [13, 14],
  [14, 15],
  [15, 16],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [5, 9],
  [9, 13],
  [13, 17],
];

/** A point in the picture, in its own pixels. */
export interface Dot {
  x: number;
  y: number;
}

/** One hand as the picture draws it: its bones as segments, its joints, its palm. */
export interface Drawn {
  bones: Array<readonly [Dot, Dot]>;
  joints: Dot[];
  palm: Dot | undefined;
}

/** `hand` in a `w`×`h` picture of the camera: only the joints the tracker is sure of. */
export function drawnOf(hand: Hand, w: number, h: number): Drawn {
  const dot = (p: HandPoint): Dot => ({ x: p.x * w, y: p.y * h });
  const sure = (i: number): HandPoint | undefined => {
    const p = hand.points[i];
    return p && p.c >= SURE ? p : undefined;
  };
  const bones: Array<readonly [Dot, Dot]> = [];
  for (const [a, b] of BONES) {
    const pa = sure(a);
    const pb = sure(b);
    if (pa && pb) bones.push([dot(pa), dot(pb)]);
  }
  const joints = hand.points.filter((p) => p.c >= SURE).map(dot);
  const base = [0, 5, 9, 13, 17].map(sure).filter((p): p is HandPoint => p !== undefined);
  const palm = base.length
    ? dot({
        x: base.reduce((s, p) => s + p.x, 0) / base.length,
        y: base.reduce((s, p) => s + p.y, 0) / base.length,
        c: 1,
      })
    : undefined;
  return { bones, joints, palm };
}

/** The region of the camera that spans the screen, in a `w`×`h` picture. */
export function regionOf(w: number, h: number): { x: number; y: number; w: number; h: number } {
  return {
    x: REGION.x0 * w,
    y: REGION.y0 * h,
    w: (REGION.x1 - REGION.x0) * w,
    h: (REGION.y1 - REGION.y0) * h,
  };
}

/** What the sentence under the picture says. */
export type Status = "noHand" | "asleep" | "holding" | "awake";

/** The sentence for what the recogniser reads, asleep or awake. */
export function statusOf(look: Look, awake: boolean): Status {
  if (!look.hand && !look.pair) return "noHand";
  if (awake) return "awake";
  return look.pose === "open" && look.hold > 0 ? "holding" : "asleep";
}

/** The shape's name under the sentence: two hands pinching, else the followed hand's shape. */
export function shapeOf(look: Look): Pose | "two" | undefined {
  if (look.pair) return "two";
  return look.hand ? look.pose : undefined;
}

/** A gesture's toast: which gesture, what it did (undefined: nothing is bound to it). */
export interface Toast {
  gesture: GestureEvent["gesture"];
  binding: HandBinding | undefined;
}

/**
 * Whether a gesture gets a toast, and which. Only what happens once or starts gets one, never each
 * move of a lasting gesture; pointing gets none, as the pointer itself shows it. Asleep, only the
 * gesture that wakes control gets one: a hand that passes the camera shows nothing.
 */
export function toastOf(
  event: GestureEvent,
  binding: HandBinding | undefined,
  act: Act | undefined,
  awake: boolean,
): Toast | undefined {
  if (event.phase !== "once" && event.phase !== "start") return undefined;
  if (event.gesture === "point" && binding?.action === "pointer.move") return undefined;
  if (!awake && act?.awake !== true) return undefined;
  return { gesture: event.gesture, binding };
}

/** The fills the settings name in their own words (settings-ui/hands.ts). */
const FILLS: Record<string, "fillLeft" | "fillRight" | "fillFull"> = {
  left: "fillLeft",
  right: "fillRight",
  full: "fillFull",
};

/** How a binding is named: a hand action's own word, a fill's, or else its command's title. */
export type BindingName =
  | { kind: "hand"; action: HandAction }
  | { kind: "fill"; key: "fillLeft" | "fillRight" | "fillFull" }
  | { kind: "command"; id: string };

export function bindingNameOf(binding: HandBinding): BindingName {
  const hand = HAND_ACTIONS.find((a) => a === binding.action);
  if (hand) return { kind: "hand", action: hand };
  const fill = (binding.args as { fill?: unknown } | undefined)?.fill;
  if (binding.action === "desk.windows.fill" && typeof fill === "string" && FILLS[fill]) {
    return { kind: "fill", key: FILLS[fill] };
  }
  return { kind: "command", id: binding.action };
}
