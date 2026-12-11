/**
 * What each hand gesture does (ADR 0510): the desk's defaults, with the person's own bindings over
 * them, as the keyboard's personal layer works (desk.keys.bindings). A binding names an action:
 * `hands.wake` and `hands.sleep` turn gesture control on and off, `pointer.*` acts with the system
 * pointer where the hand points, and anything else is a desk command run with `args`. An empty
 * action takes the gesture's default away. The settings' hands section writes the personal list.
 */
import { CONTINUOUS, GESTURES, type Gesture, isGesture } from "./types";

export const HANDS_ENABLED = "desk.hands.enabled";
export const HANDS_BINDINGS = "desk.hands.bindings";
export const HANDS_SENSITIVITY = "desk.hands.sensitivity";
export const HANDS_HAND = "desk.hands.hand";

/** One gesture's action, as the settings keep it. */
export interface HandBinding {
  gesture: Gesture;
  action: string;
  args?: unknown;
}

/** The actions only the hands have; every other action is a command. */
export const HAND_ACTIONS = [
  "hands.wake",
  "hands.sleep",
  "pointer.move",
  "pointer.click",
  "pointer.double",
  "pointer.secondary",
  "pointer.drag",
  "pointer.scroll",
] as const;

export type HandAction = (typeof HAND_ACTIONS)[number];

/** Actions that follow a lasting gesture; the others run once, on its start or by itself. */
export const LASTING_ACTIONS: ReadonlySet<string> = new Set([
  "pointer.move",
  "pointer.drag",
  "pointer.scroll",
]);

/** The table's defaults; the third stage's gestures start unbound. */
export const DEFAULT_BINDINGS: readonly HandBinding[] = [
  { gesture: "palm-hold", action: "hands.wake" },
  { gesture: "hand-down", action: "hands.sleep" },
  { gesture: "wave", action: "desk.keys.quit" },
  { gesture: "point", action: "pointer.move" },
  { gesture: "pinch", action: "pointer.click" },
  { gesture: "double-pinch", action: "pointer.double" },
  { gesture: "middle-pinch", action: "pointer.secondary" },
  { gesture: "pinch-drag", action: "pointer.drag" },
  { gesture: "drag-edge-left", action: "desk.windows.fill", args: { fill: "left" } },
  { gesture: "drag-edge-right", action: "desk.windows.fill", args: { fill: "right" } },
  { gesture: "flick-up", action: "desk.windows.fill", args: { fill: "full" } },
  { gesture: "flick-down", action: "desk.windows.put-away" },
  { gesture: "swipe-left", action: "desk.shell.desktop-previous" },
  { gesture: "swipe-right", action: "desk.shell.desktop-next" },
  { gesture: "push-up", action: "desk.shell.desktops-overview" },
  { gesture: "push-down", action: "desk.keys.quit" },
  { gesture: "fist-scroll", action: "pointer.scroll" },
  { gesture: "call", action: "desk.shell.talk" },
  { gesture: "push", action: "desk.eris.stop" },
];

const ACTION = /^$|^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

/** Whether `value` is a binding the settings may hold. */
export function isHandBinding(value: unknown): value is HandBinding {
  if (!value || typeof value !== "object") return false;
  const b = value as Partial<HandBinding>;
  if (!isGesture(b.gesture) || typeof b.action !== "string") return false;
  if (b.action.length > 128 || !ACTION.test(b.action)) return false;
  return fits(b.gesture, b.action);
}

/** Lasting actions need a lasting gesture, and a lasting gesture takes only those or a command. */
export function fits(gesture: Gesture, action: string): boolean {
  if (!LASTING_ACTIONS.has(action)) return true;
  return CONTINUOUS.has(gesture);
}

/** What each gesture does: the defaults, then the person's list in order; the last one wins. */
export function resolveBindings(personal: unknown): Map<Gesture, HandBinding> {
  const map = new Map<Gesture, HandBinding>();
  for (const b of DEFAULT_BINDINGS) map.set(b.gesture, b);
  for (const b of Array.isArray(personal) ? personal : []) {
    if (!isHandBinding(b)) continue;
    if (b.action === "") map.delete(b.gesture);
    else map.set(b.gesture, b.args === undefined ? { gesture: b.gesture, action: b.action } : b);
  }
  return map;
}

/** The personal list after binding `gesture` to `action`: entries that match a default go. */
export function rebind(
  personal: unknown,
  gesture: Gesture,
  action: string,
  args?: unknown,
): HandBinding[] {
  const rest = (Array.isArray(personal) ? personal : []).filter(
    (b): b is HandBinding => isHandBinding(b) && b.gesture !== gesture,
  );
  const fallback = DEFAULT_BINDINGS.find((b) => b.gesture === gesture);
  const same =
    (fallback?.action ?? "") === action && JSON.stringify(fallback?.args) === JSON.stringify(args);
  if (same) return rest;
  return [...rest, args === undefined ? { gesture, action } : { gesture, action, args }];
}

/** Every gesture, in the table's order, for the settings. */
export const ALL_GESTURES: readonly Gesture[] = GESTURES;
