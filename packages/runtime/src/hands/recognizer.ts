/**
 * The recogniser (ADR 0510): camera frames in, gestures out. It follows one hand (the person's
 * chosen hand first), reads its shape each frame, settles a shape only after two frames agree,
 * and turns shapes and movement into the gestures of the table: a held palm, a pointing finger
 * that leads the pointer, a pinch that clicks or drags, a fist that scrolls, a sweep, a push, a
 * wave, a circle, and two pinching hands that spread or squeeze. It does not know what a gesture
 * does; bindings decide that. `sensitivity` (0.5 to 2) makes every gesture easier above 1.
 */
import { PointFilter } from "./filter";
import { Track } from "./motion";
import {
  at,
  dist,
  J,
  type Pose,
  palmOf,
  pinchPointOf,
  poseOf,
  readable,
  sizeOf,
  squared,
} from "./poses";
import { TUNING } from "./tuning";
import type { GestureEvent, Hand, HandsFrame } from "./types";
import { WayBack } from "./way-back";

/** What the recogniser reads now, for the hands' HUD (hud.ts): the hand it follows, its settled
 * shape, whether two hands pinch together, and how far a held open palm is on its way to
 * `palm-hold`, from 0 to 1. */
export interface Look {
  hand: Hand | undefined;
  pose: Pose;
  pair: boolean;
  hold: number;
}

export interface RecogniserOptions {
  /** The hand followed first when both are in view. */
  hand: "right" | "left";
  /** 0.5 to 2: above 1, smaller movements count. */
  sensitivity: number;
}

/** The part of the camera frame that spans the screen, so the hand need not reach its edges. */
export const REGION = { x0: 0.2, x1: 0.8, y0: 0.15, y1: 0.75 } as const;
const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const toScreen = (p: { x: number; y: number }): { x: number; y: number } => ({
  x: (p.x - REGION.x0) / (REGION.x1 - REGION.x0),
  y: (p.y - REGION.y0) / (REGION.y1 - REGION.y0),
});

interface Pinch {
  start: { x: number; y: number };
  /** The cursor minus the pinch point when it began, so the pointer does not jump. */
  offset: { x: number; y: number };
  last: { x: number; y: number };
  dragging: boolean;
}

export class Recogniser {
  #options: RecogniserOptions;
  readonly #emit: (event: GestureEvent) => void;
  readonly #filter = new PointFilter();
  readonly #track = new Track();
  readonly #wayBack = new WayBack();
  #candidate: Pose = "none";
  #pose: Pose = "none";
  #since = 0;
  #held = false;
  #cooldown = 0;
  #cursor = { x: 0.5, y: 0.5 };
  #pinch: Pinch | undefined;
  #lastTap = Number.NEGATIVE_INFINITY;
  #scrollAt = 0;
  #pair: number | undefined;
  #lastSeen: number | undefined;
  #lastWrist = 0;
  #lastVy = 0;
  #down = true;
  #vertical: { gesture: "push-up" | "push-down"; at: number } | undefined;
  #hand: Hand | undefined;
  #now = 0;

  constructor(options: RecogniserOptions, emit: (event: GestureEvent) => void) {
    this.#options = options;
    this.#emit = emit;
  }

  set options(options: RecogniserOptions) {
    this.#options = options;
  }

  get #scale(): number {
    return Math.min(2, Math.max(0.5, this.#options.sensitivity || 1));
  }

  /** What it reads now; the hold counts the time an open palm has stayed. */
  get look(): Look {
    const due = TUNING.holdMs / this.#scale;
    const open = this.#pose === "open" && this.#hand !== undefined;
    const hold = !open
      ? 0
      : this.#held
        ? 1
        : Math.min(1, Math.max(0, (this.#now - this.#since) / due));
    return { hand: this.#hand, pose: this.#pose, pair: this.#pair !== undefined, hold };
  }

  /** Read one camera frame. */
  feed(frame: HandsFrame): void {
    const t = frame.at;
    this.#now = t;
    const hands = frame.hands.filter(readable);
    const hand = this.#primary(hands);
    this.#hand = hand;
    if (!hand) {
      this.#lost(t);
      return;
    }
    this.#lastSeen = t;
    this.#down = false;
    this.#lastWrist = at(hand, J.Wrist).y;
    const shape = squared(hand, frame.aspect);
    const other = hands.find((h) => h !== hand);
    if (this.#twoHands(shape, other && squared(other, frame.aspect))) return;
    const raw = poseOf(shape, this.#pose === "pinch", this.#scale);
    if (raw === this.#candidate && raw !== this.#pose) this.#settle(raw, t, hand);
    this.#candidate = raw;
    const palm = toScreen(palmOf(hand));
    this.#track.push({ t, x: palm.x, y: palm.y, size: sizeOf(shape) });
    // Once it rests after a sweep, how it came there is no movement of the next gesture.
    if (this.#wayBack.follow(palm, t, this.#track)) this.#track.clear();
    this.#lastVy = this.#track.velocity(150).vy;
    this.#step(hand, t);
  }

  /** Forget the hand: anything under way ends. */
  reset(): void {
    this.#wayBack.clear();
    this.#leave();
  }

  /** The hand is out of sight, maybe for a frame: what its shape was doing ends. */
  #leave(): void {
    this.#end(true);
    this.#pose = "none";
    this.#candidate = "none";
    this.#track.clear();
    this.#filter.reset();
    this.#pair = undefined;
    this.#hand = undefined;
  }

  #primary(hands: Hand[]): Hand | undefined {
    const rank = (h: Hand): number =>
      h.side === this.#options.hand ? 2 : h.side === "unknown" ? 1 : 0;
    return [...hands].sort((a, b) => rank(b) - rank(a) || b.score - a.score)[0];
  }

  /** The followed hand left the view: a drop out of the bottom, or a long absence, is hand-down. */
  #lost(t: number): void {
    this.#vertical = undefined;
    if (this.#pose !== "none" || this.#pair !== undefined) this.#leave();
    if (this.#down || this.#lastSeen === undefined) return;
    const dropped = this.#lastWrist > TUNING.downY && this.#lastVy > 0.3;
    if (dropped || t - this.#lastSeen >= TUNING.lostMs) {
      this.#down = true;
      this.#wayBack.clear();
      this.#emit({ gesture: "hand-down", phase: "once" });
    }
  }

  /** Two pinching hands: spread or squeeze once per pair of pinches. */
  #twoHands(hand: Hand, other: Hand | undefined): boolean {
    const pinching = (h: Hand): boolean =>
      poseOf(h, this.#pair !== undefined, this.#scale) === "pinch";
    if (!other || !pinching(hand) || !pinching(other)) {
      if (this.#pair !== undefined) {
        this.#pair = undefined;
        this.#pose = "none";
        this.#candidate = "none";
      }
      return false;
    }
    const apart = dist({ ...pinchPointOf(hand), c: 1 }, { ...pinchPointOf(other), c: 1 });
    if (this.#pair === undefined) {
      this.#end(true);
      this.#pose = "none";
      this.#pair = apart;
      return true;
    }
    const ratio = apart / Math.max(1e-3, this.#pair);
    const s = this.#scale;
    const gesture =
      ratio >= 1 + (TUNING.spread - 1) / s
        ? "spread"
        : ratio <= 1 - (1 - TUNING.squeeze) / s
          ? "squeeze"
          : undefined;
    if (gesture) {
      this.#emit({ gesture, phase: "once" });
      this.#pair = apart;
    }
    return true;
  }

  /** A new shape: end what the old one was doing and begin the new one's. */
  #settle(pose: Pose, t: number, hand: Hand): void {
    this.#end();
    this.#vertical = undefined;
    this.#pose = pose;
    this.#since = t;
    this.#held = false;
    this.#track.clear();
    this.#filter.reset();
    if (pose === "point") {
      this.#cursor = this.#follow(toScreen(at(hand, J.IndexTip)), t);
      this.#emit({ gesture: "point", phase: "start", ...this.#cursor });
    } else if (pose === "pinch") {
      const p = toScreen(pinchPointOf(hand));
      const offset = { x: this.#cursor.x - p.x, y: this.#cursor.y - p.y };
      this.#pinch = {
        start: { ...this.#cursor },
        offset,
        last: { ...this.#cursor },
        dragging: false,
      };
    } else if (pose === "middle-pinch") {
      this.#emit({ gesture: "middle-pinch", phase: "once", ...this.#cursor });
    } else if (pose === "fist") {
      this.#scrollAt = toScreen(palmOf(hand)).y;
      this.#emit({ gesture: "fist-scroll", phase: "start", ...this.#cursor });
    }
  }

  /** The current shape's frame. */
  #step(hand: Hand, t: number): void {
    const s = this.#scale;
    switch (this.#pose) {
      case "open":
        this.#open(t, toScreen(palmOf(hand)));
        return;
      case "point": {
        this.#cursor = this.#follow(toScreen(at(hand, J.IndexTip)), t);
        this.#emit({ gesture: "point", phase: "move", ...this.#cursor });
        const { angle, length } = this.#track.turning(TUNING.circleMs);
        if (Math.abs(angle) >= 2 * Math.PI * 0.9 && length >= TUNING.circleLength / s) {
          this.#emit({
            gesture: angle > 0 ? "circle-cw" : "circle-ccw",
            phase: "once",
            ...this.#cursor,
          });
          this.#track.clear();
        }
        return;
      }
      case "pinch":
        this.#pinchMove(hand, t);
        return;
      case "fist": {
        const y = toScreen(palmOf(hand)).y;
        const step = TUNING.scrollStep / s;
        const lines = Math.trunc((y - this.#scrollAt) / step);
        if (lines !== 0) {
          this.#scrollAt += lines * step;
          this.#emit({ gesture: "fist-scroll", phase: "move", ...this.#cursor, lines });
        }
        return;
      }
      case "call":
        if (!this.#held && t - this.#since >= TUNING.callMs) {
          this.#held = true;
          this.#emit({ gesture: "call", phase: "once" });
        }
        return;
      default:
        return;
    }
  }

  /** An open hand, its palm `here`: held still, swept, pushed nearer, or waved. */
  #open(t: number, here: { x: number; y: number }): void {
    const s = this.#scale;
    const vertical = this.#vertical;
    if (vertical && t - vertical.at >= TUNING.settleMs) {
      this.#vertical = undefined;
      this.#emit({ gesture: vertical.gesture, phase: "once" });
      this.#track.clear();
    }
    if (t < this.#cooldown) return;
    const once = (gesture: GestureEvent["gesture"]): void => {
      this.#emit({ gesture, phase: "once" });
      this.#cooldown = t + TUNING.cooldownMs;
      this.#track.clear();
    };
    if (this.#track.reversals(TUNING.waveMs, TUNING.waveSwing / s) >= TUNING.waveTurns) {
      once("wave");
      return;
    }
    const { dx, dy } = this.#track.sweep(TUNING.sweepMs);
    if (Math.abs(dx) >= TUNING.swipe / s && Math.abs(dx) > 2 * Math.abs(dy)) {
      if (this.#wayBack.is("x", dx)) return;
      this.#wayBack.begin("x", dx, here);
      once(dx < 0 ? "swipe-left" : "swipe-right");
      return;
    }
    if (Math.abs(dy) >= TUNING.push / s && Math.abs(dy) > 2 * Math.abs(dx)) {
      if (this.#wayBack.is("y", dy)) return;
      this.#wayBack.begin("y", dy, here);
      // Said once the hand stays in view: a hand dropped out of it is hand-down instead.
      this.#vertical = { gesture: dy < 0 ? "push-up" : "push-down", at: t };
      this.#cooldown = t + TUNING.cooldownMs;
      return;
    }
    if (this.#track.growth(TUNING.nearMs) >= 1 + TUNING.nearer / s) {
      once("push");
      return;
    }
    if (this.#held || t - this.#since < TUNING.holdMs / s) return;
    const still = this.#track.sweep(TUNING.stillMs);
    const span = this.#track.within(TUNING.stillMs);
    const wide = span.length
      ? Math.max(...span.map((p) => p.x)) -
        Math.min(...span.map((p) => p.x)) +
        Math.max(...span.map((p) => p.y)) -
        Math.min(...span.map((p) => p.y))
      : 0;
    if (still.dt >= TUNING.stillMs * 0.75 && wide < TUNING.still) {
      this.#held = true;
      this.#emit({ gesture: "palm-hold", phase: "once" });
    }
  }

  /** A pinch: once it moves, it drags. */
  #pinchMove(hand: Hand, t: number): void {
    const pinch = this.#pinch;
    if (!pinch) return;
    const p = toScreen(pinchPointOf(hand));
    const raw = { x: p.x + pinch.offset.x, y: p.y + pinch.offset.y };
    const point = this.#follow(raw, t);
    pinch.last = point;
    this.#cursor = point;
    if (!pinch.dragging) {
      const moved = Math.hypot(point.x - pinch.start.x, point.y - pinch.start.y);
      if (moved < TUNING.dragStart / this.#scale) return;
      pinch.dragging = true;
      this.#emit({ gesture: "pinch-drag", phase: "start", ...pinch.start });
    }
    this.#emit({ gesture: "pinch-drag", phase: "move", ...point });
  }

  /** End what the current shape was doing; `cancel` drops a pinch that has not dragged yet. */
  #end(cancel = false): void {
    const pose = this.#pose;
    if (pose === "point") this.#emit({ gesture: "point", phase: "end", ...this.#cursor });
    if (pose === "fist") this.#emit({ gesture: "fist-scroll", phase: "end", ...this.#cursor });
    if (pose === "pinch") this.#release(cancel);
    this.#pose = "none";
  }

  #release(cancel: boolean): void {
    const pinch = this.#pinch;
    this.#pinch = undefined;
    if (!pinch || (cancel && !pinch.dragging)) return;
    const t = this.#track.within(0)[0]?.t ?? 0;
    if (!pinch.dragging) {
      const double = t - this.#lastTap <= TUNING.doubleMs;
      this.#lastTap = double ? Number.NEGATIVE_INFINITY : t;
      this.#emit({ gesture: double ? "double-pinch" : "pinch", phase: "once", ...pinch.start });
      return;
    }
    const end = pinch.last;
    this.#emit({ gesture: "pinch-drag", phase: "end", ...end });
    if (cancel) return;
    const { vy } = this.#track.velocity(150);
    const flick = TUNING.flick / this.#scale;
    if (end.x <= TUNING.edge) this.#emit({ gesture: "drag-edge-left", phase: "once", ...end });
    else if (end.x >= 1 - TUNING.edge)
      this.#emit({ gesture: "drag-edge-right", phase: "once", ...end });
    else if (vy <= -flick) this.#emit({ gesture: "flick-up", phase: "once", ...end });
    else if (vy >= flick) this.#emit({ gesture: "flick-down", phase: "once", ...end });
  }

  /** A smoothed point on the screen, inside it. */
  #follow(p: { x: number; y: number }, t: number): { x: number; y: number } {
    const f = this.#filter.next(p.x, p.y, t);
    return { x: clamp(f.x), y: clamp(f.y) };
  }
}
