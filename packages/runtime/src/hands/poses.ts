/**
 * What one hand's shape is in one frame, from its 21 points (ADR 0510). Distances are measured in
 * hand sizes (wrist to the middle finger's base), so a hand near the camera and one far from it
 * read alike, on a hand in one unit both ways (`squared`): the camera's picture is wider than high,
 * and as it comes a finger across it would measure shorter than the same finger upright. A finger
 * is out when its tip is farther from the wrist than its middle joint; a pinch
 * is a thumb tip near a finger tip, with a wider release than its start so it does not flicker.
 * The shapes macOS turns into video reactions (a thumb up or down, a victory sign) are `reserved`,
 * so nothing acts on them.
 */
import type { Hand, HandPoint } from "./types";

export const J = {
  Wrist: 0,
  ThumbIp: 3,
  ThumbTip: 4,
  IndexMcp: 5,
  IndexPip: 6,
  IndexTip: 8,
  MiddleMcp: 9,
  MiddlePip: 10,
  MiddleTip: 12,
  RingMcp: 13,
  RingPip: 14,
  RingTip: 16,
  LittleMcp: 17,
  LittlePip: 18,
  LittleTip: 20,
} as const;

export type Pose =
  | "open"
  | "fist"
  | "point"
  | "pinch"
  | "middle-pinch"
  | "call"
  | "reserved"
  | "none";

/** How close a pinch starts and how far it lets go, in hand sizes. */
export const PINCH = { on: 0.3, off: 0.45 } as const;

const ORIGIN: HandPoint = { x: 0, y: 0, c: 0 };
export const at = (hand: Hand, joint: number): HandPoint => hand.points[joint] ?? ORIGIN;
export const dist = (a: HandPoint, b: HandPoint): number => Math.hypot(a.x - b.x, a.y - b.y);

/** `hand` with x and y in one unit, the picture's height: what its shape is measured on. */
export function squared(hand: Hand, aspect: number): Hand {
  return { ...hand, points: hand.points.map((p) => ({ ...p, x: p.x * aspect })) };
}

/** Wrist to the middle finger's base: the unit every distance is read in. */
export function sizeOf(hand: Hand): number {
  return Math.max(1e-3, dist(at(hand, J.Wrist), at(hand, J.MiddleMcp)));
}

/** The middle of the palm: the wrist and the four fingers' bases. */
export function palmOf(hand: Hand): { x: number; y: number } {
  const joints = [J.Wrist, J.IndexMcp, J.MiddleMcp, J.RingMcp, J.LittleMcp];
  const sum = joints.reduce((s, j) => ({ x: s.x + at(hand, j).x, y: s.y + at(hand, j).y }), {
    x: 0,
    y: 0,
  });
  return { x: sum.x / joints.length, y: sum.y / joints.length };
}

/** Where a pinch holds: between the thumb's and the index finger's tips. */
export function pinchPointOf(hand: Hand): { x: number; y: number } {
  const a = at(hand, J.ThumbTip);
  const b = at(hand, J.IndexTip);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Whether the tracker found enough of the hand to read its shape. */
export function readable(hand: Hand): boolean {
  return hand.points.length === 21 && hand.points.filter((p) => p.c >= 0.3).length >= 15;
}

const out = (hand: Hand, pip: number, tip: number): boolean => {
  const wrist = at(hand, J.Wrist);
  return dist(at(hand, tip), wrist) > dist(at(hand, pip), wrist) * 1.12;
};

/** Whether the thumb is out by `least` hand sizes: away from the index finger's base, and straight. */
const thumbOut = (hand: Hand, least: number): boolean => {
  const tip = at(hand, J.ThumbTip);
  const wrist = at(hand, J.Wrist);
  return (
    dist(tip, at(hand, J.IndexMcp)) > least * sizeOf(hand) &&
    dist(tip, wrist) > dist(at(hand, J.ThumbIp), wrist)
  );
};

export interface Fingers {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  little: boolean;
}

export function fingersOf(hand: Hand): Fingers {
  return {
    thumb: thumbOut(hand, 0.55),
    index: out(hand, J.IndexPip, J.IndexTip),
    middle: out(hand, J.MiddlePip, J.MiddleTip),
    ring: out(hand, J.RingPip, J.RingTip),
    little: out(hand, J.LittlePip, J.LittleTip),
  };
}

/**
 * The shape of a `squared` hand. `pinching` says whether it pinched in the frame before, for the
 * release's wider threshold; `scale` (0.5 to 2) makes pinches easier above 1.
 */
export function poseOf(hand: Hand, pinching = false, scale = 1): Pose {
  if (!readable(hand)) return "none";
  const size = sizeOf(hand);
  const thumbTip = at(hand, J.ThumbTip);
  const limit = (pinching ? PINCH.off : PINCH.on) * scale * size;
  const f = fingersOf(hand);
  const toIndex = dist(thumbTip, at(hand, J.IndexTip));
  const toMiddle = dist(thumbTip, at(hand, J.MiddleTip));
  // A pinch's finger reaches out to the thumb; a fist's thumb only rests on curled fingers.
  const reaches = (tip: number, mcp: number) => dist(at(hand, tip), at(hand, mcp)) > 0.4 * size;
  if (toIndex < limit && toIndex <= toMiddle && reaches(J.IndexTip, J.IndexMcp)) return "pinch";
  const middle = toMiddle < PINCH.on * scale * size && reaches(J.MiddleTip, J.MiddleMcp);
  if (middle && f.index && toIndex > PINCH.off * size) return "middle-pinch";
  const fingers = [f.index, f.middle, f.ring, f.little].filter(Boolean).length;
  // With the little finger out alone the thumb need not be far out: no other shape looks like it.
  if (f.little && fingers === 1 && thumbOut(hand, 0.45)) return "call";
  if (f.index && f.middle && !f.ring && !f.little) return "reserved";
  if (f.thumb && fingers === 0) {
    // A thumb up or down: reactions on macOS. A fist keeps its thumb across the fingers.
    const vertical = Math.abs(thumbTip.y - at(hand, J.Wrist).y) > 0.9 * size;
    if (vertical) return "reserved";
  }
  // The thumb may lie along the palm: people hold up a flat hand as often as a spread one.
  if (fingers === 4) return "open";
  if (f.index && !f.middle && !f.ring && !f.little) return "point";
  if (fingers === 0) return "fist";
  return "none";
}
