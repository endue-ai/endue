/**
 * Hand gestures in front of the camera (ADR 0510): the hands the core tracks (hands.frame), the
 * gestures the recogniser makes of them, and what the desk's host offers to start tracking and to
 * act with the system pointer. Points are fractions of the camera frame from its top left,
 * mirrored as the person sees themselves.
 */

/** One point of a hand: `c` is the tracker's confidence, 0 when it was not found. */
export interface HandPoint {
  x: number;
  y: number;
  c: number;
}

export type HandSide = "left" | "right" | "unknown";

/** One hand: 21 points, wrist first, then each finger from its base to its tip. */
export interface Hand {
  side: HandSide;
  score: number;
  points: readonly HandPoint[];
}

/** The hands one camera frame shows; `at` in milliseconds since tracking started, `aspect` the
 * picture's width over its height. */
export interface HandsFrame {
  at: number;
  aspect: number;
  hands: readonly Hand[];
}

/** Why tracking ended. */
export type HandsEnd = "stopped" | "revoked" | "device";

/** What hands.pointer does at a point of the main display. */
export type PointerAct = "move" | "press" | "release" | "click" | "double" | "secondary" | "scroll";

/** What the desk's host offers for hand gestures; hosts without a camera leave it out. */
export interface HandsHost {
  /** Open the camera; frames reach `onFrame` until `stop` or `onEnded`. Rejects when refused. */
  start(
    onFrame: (frame: HandsFrame) => void,
    onEnded: (reason: HandsEnd) => void,
    fps?: number,
  ): Promise<{ stop(): Promise<void> }>;
  /** Act with the system pointer at x, y, fractions of the main display. */
  pointer(act: PointerAct, x: number, y: number, lines?: number): Promise<void>;
}

/** The gestures of the table in ADR 0510; every one can be bound to an action. */
export const GESTURES = [
  "palm-hold",
  "hand-down",
  "wave",
  "point",
  "pinch",
  "double-pinch",
  "middle-pinch",
  "pinch-drag",
  "drag-edge-left",
  "drag-edge-right",
  "flick-up",
  "flick-down",
  "spread",
  "squeeze",
  "swipe-left",
  "swipe-right",
  "push-up",
  "push-down",
  "fist-scroll",
  "call",
  "push",
  "circle-cw",
  "circle-ccw",
] as const;

export type Gesture = (typeof GESTURES)[number];

/** Gestures that last: they start, move and end; the rest happen once. */
export const CONTINUOUS: ReadonlySet<Gesture> = new Set(["point", "pinch-drag", "fist-scroll"]);

/** One recognised gesture. `x`, `y`: where, as fractions of the screen; `lines`: for a scroll. */
export interface GestureEvent {
  gesture: Gesture;
  phase: "once" | "start" | "move" | "end";
  x?: number;
  y?: number;
  lines?: number;
}

export function isGesture(value: unknown): value is Gesture {
  return typeof value === "string" && (GESTURES as readonly string[]).includes(value);
}
