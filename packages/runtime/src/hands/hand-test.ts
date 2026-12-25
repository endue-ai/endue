/**
 * Hands for the hand gesture tests: 21 points of an upright hand in a given shape, its palm at
 * (cx, cy) of a camera frame of 4 by 3 and `s` (wrist to the middle finger's base) of it tall.
 */
import type { Hand, HandPoint, HandSide, HandsFrame } from "./types";

/** The camera's picture: 640 by 480. */
export const ASPECT = 4 / 3;

export type Shape =
  | "open"
  | "flat"
  | "fist"
  | "point"
  | "pinch"
  | "middle-pinch"
  | "call"
  | "victory";

const FINGERS = { index: -0.3, middle: -0.1, ring: 0.1, little: 0.3 } as const;
type Finger = keyof typeof FINGERS;

export function hand(shape: Shape, cx = 0.5, cy = 0.45, s = 0.1, side: HandSide = "right"): Hand {
  const p = (x: number, y: number): HandPoint => ({
    x: cx + (x * s) / ASPECT,
    y: cy + y * s,
    c: 1,
  });
  const up: Record<Shape, Finger[]> = {
    open: ["index", "middle", "ring", "little"],
    flat: ["index", "middle", "ring", "little"],
    fist: [],
    point: ["index"],
    pinch: ["middle", "ring", "little"],
    "middle-pinch": ["index", "ring", "little"],
    call: ["little"],
    victory: ["index", "middle"],
  };
  const finger = (name: Finger): HandPoint[] => {
    const x = FINGERS[name];
    return up[shape].includes(name)
      ? [p(x, 0), p(x, -0.35), p(x, -0.6), p(x, -0.8)]
      : [p(x, 0), p(x, -0.25), p(x, -0.1), p(x, 0.05)];
  };
  const index = finger("index");
  const middle = finger("middle");
  if (shape === "middle-pinch") middle.splice(1, 3, p(-0.05, -0.3), p(0, -0.4), p(0.05, -0.45));
  if (shape === "pinch") index.splice(1, 3, p(-0.4, -0.3), p(-0.5, -0.4), p(-0.55, -0.45));
  const thumbOut = shape === "open" || shape === "call";
  const thumb = thumbOut
    ? [p(-0.3, 0.7), p(-0.5, 0.5), p(-0.65, 0.35), p(-0.85, 0.15)]
    : [p(-0.3, 0.7), p(-0.35, 0.5), p(-0.3, 0.4), p(-0.2, 0.3)];
  // A flat hand: its thumb lies up along the palm, its tip by the index finger's base.
  if (shape === "flat") thumb.splice(1, 3, p(-0.45, 0.4), p(-0.5, 0.15), p(-0.52, -0.1));
  if (shape === "pinch") thumb[3] = p(-0.53, -0.43);
  if (shape === "middle-pinch") thumb[3] = p(0.03, -0.43);
  return {
    side,
    score: 0.9,
    points: [p(0, 1), ...thumb, ...index, ...middle, ...finger("ring"), ...finger("little")],
  };
}

/** One frame at `at` ms with these hands. */
export const frame = (at: number, ...hands: Hand[]): HandsFrame => ({
  at,
  aspect: ASPECT,
  hands,
});
