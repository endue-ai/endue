import { describe, expect, it } from "vitest";
import { frame, hand, type Shape } from "./hand-test";
import { Recogniser } from "./recognizer";
import type { GestureEvent, Hand } from "./types";

const FRAME_MS = 33;

/** A recogniser fed frame by frame, and what it said. */
function setup(sensitivity = 1) {
  const events: GestureEvent[] = [];
  const r = new Recogniser({ hand: "right", sensitivity }, (e) => events.push(e));
  let t = 0;
  const feed = (...hands: Hand[]) => {
    r.feed(frame(t, ...hands));
    t += FRAME_MS;
  };
  /** `ms` of one shape, moving from `from` to `to` (camera fractions of the palm). */
  const hold = (shape: Shape, ms: number, from = [0.5, 0.45], to = from, s = 0.1) => {
    const n = Math.max(1, Math.round(ms / FRAME_MS));
    for (let i = 0; i < n; i++) {
      const k = n === 1 ? 1 : i / (n - 1);
      const x = (from[0] ?? 0) + ((to[0] ?? 0) - (from[0] ?? 0)) * k;
      const y = (from[1] ?? 0) + ((to[1] ?? 0) - (from[1] ?? 0)) * k;
      feed(hand(shape, x, y, s));
    }
  };
  const names = () => events.map((e) => `${e.gesture}:${e.phase}`);
  const once = () => events.filter((e) => e.phase === "once").map((e) => e.gesture);
  return { r, events, feed, hold, names, once, gap: (ms: number) => (t += ms) };
}

describe("Recogniser", () => {
  it("a pointing finger leads the pointer and ends with its shape", () => {
    const { hold, names, events } = setup();
    hold("point", 300, [0.4, 0.4], [0.6, 0.5]);
    hold("open", 100);
    expect(names()[0]).toBe("point:start");
    expect(names()).toContain("point:move");
    expect(names()).toContain("point:end");
    const moves = events.filter((e) => e.gesture === "point" && e.phase === "move");
    expect((moves.at(-1)?.x ?? 0) > (moves[0]?.x ?? 1)).toBe(true);
  });

  it("a short pinch clicks where the pointer is, and two pinches double click", () => {
    const { hold, once, events } = setup();
    hold("point", 200, [0.6, 0.4]);
    hold("pinch", 120, [0.6, 0.4]);
    hold("open", 100, [0.6, 0.4]);
    expect(once()).toEqual(["pinch"]);
    const pointer = events.filter((e) => e.gesture === "point").at(-1);
    const click = events.find((e) => e.gesture === "pinch");
    expect(click?.x).toBeCloseTo(pointer?.x ?? 0, 2);
    hold("pinch", 120, [0.6, 0.4]);
    hold("open", 100, [0.6, 0.4]);
    expect(once()).toEqual(["pinch", "double-pinch"]);
  });

  it("a pinch that moves drags, and dropped at the left edge fills that half", () => {
    const { hold, names, once } = setup();
    hold("pinch", 100, [0.5, 0.45]);
    hold("pinch", 400, [0.5, 0.45], [0.1, 0.45]);
    hold("open", 100, [0.1, 0.45]);
    expect(names()).toContain("pinch-drag:start");
    expect(names()).toContain("pinch-drag:move");
    expect(names()).toContain("pinch-drag:end");
    expect(once()).toEqual(["drag-edge-left"]);
  });

  it("an open palm swept sideways changes desktops, up or down pushes", () => {
    const right = setup();
    right.hold("open", 100, [0.35, 0.45]);
    right.hold("open", 250, [0.35, 0.45], [0.65, 0.45]);
    expect(right.once()).toEqual(["swipe-right"]);
    const up = setup();
    up.hold("open", 100, [0.5, 0.6]);
    up.hold("open", 250, [0.5, 0.6], [0.5, 0.35]);
    up.hold("open", 300, [0.5, 0.35]);
    expect(up.once()).toEqual(["push-up"]);
  });

  it("an open palm held still wakes, once", () => {
    const { hold, once } = setup();
    hold("open", 1500);
    expect(once()).toEqual(["palm-hold"]);
  });

  it("a flat palm wakes as a spread one does", () => {
    const { hold, once } = setup();
    hold("flat", 1500);
    expect(once()).toEqual(["palm-hold"]);
  });

  it("the hand coming back from a sweep is no sweep, at once or after a rest", () => {
    for (const rest of [0, 300, 900, 1300]) {
      const { hold, once } = setup();
      hold("open", 100, [0.65, 0.45]);
      hold("open", 250, [0.65, 0.45], [0.35, 0.45]);
      if (rest) hold("open", rest, [0.35, 0.45]);
      hold("open", 300, [0.35, 0.45], [0.65, 0.45]);
      hold("open", 300, [0.65, 0.45]);
      expect(once().filter((g) => g.startsWith("swipe"))).toEqual(["swipe-left"]);
      // Back and at rest: a sweep either way counts again.
      hold("open", 900, [0.65, 0.45]);
      hold("open", 250, [0.65, 0.45], [0.35, 0.45]);
      expect(once().filter((g) => g.startsWith("swipe"))).toEqual(["swipe-left", "swipe-left"]);
    }
  });

  it("a hand that stays where it swept to is asked back on purpose", () => {
    const { hold, once } = setup();
    hold("open", 100, [0.65, 0.45]);
    hold("open", 250, [0.65, 0.45], [0.35, 0.45]);
    hold("open", 2000, [0.35, 0.45]);
    hold("open", 250, [0.35, 0.45], [0.65, 0.45]);
    expect(once().filter((g) => g.startsWith("swipe"))).toEqual(["swipe-left", "swipe-right"]);
  });

  it("a sweep the other way counts from where the hand came back to rest", () => {
    const { hold, once } = setup();
    hold("open", 100, [0.65, 0.45]);
    hold("open", 250, [0.65, 0.45], [0.35, 0.45]);
    hold("open", 800, [0.35, 0.45], [0.55, 0.45]);
    hold("open", 400, [0.55, 0.45]);
    hold("open", 250, [0.55, 0.45], [0.85, 0.45]);
    expect(once().filter((g) => g.startsWith("swipe"))).toEqual(["swipe-left", "swipe-right"]);
  });

  it("a frame that loses the hand on its way back makes no sweep of the rest", () => {
    const { hold, feed, once } = setup();
    hold("open", 100, [0.75, 0.45]);
    hold("open", 300, [0.75, 0.45], [0.25, 0.45]);
    hold("open", 700, [0.25, 0.45]);
    hold("open", 100, [0.25, 0.45], [0.4, 0.45]);
    feed();
    hold("open", 250, [0.45, 0.45], [0.75, 0.45]);
    expect(once().filter((g) => g.startsWith("swipe"))).toEqual(["swipe-left"]);
  });

  it("the hand coming down after a push up does not push down", () => {
    const { hold, once } = setup();
    hold("open", 100, [0.5, 0.6]);
    hold("open", 250, [0.5, 0.6], [0.5, 0.35]);
    hold("open", 800, [0.5, 0.35]);
    hold("open", 250, [0.5, 0.35], [0.5, 0.6]);
    hold("open", 500, [0.5, 0.6]);
    expect(once().filter((g) => g.startsWith("push"))).toEqual(["push-up"]);
  });

  it("a palm coming nearer the camera is a push", () => {
    const { hold, feed, once } = setup();
    hold("open", 100, [0.5, 0.45], [0.5, 0.45], 0.08);
    for (let i = 0; i < 8; i++) feed(hand("open", 0.5, 0.45, 0.08 + i * 0.008));
    expect(once()).toEqual(["push"]);
  });

  it("a waving palm waves", () => {
    const { hold, once } = setup();
    hold("open", 100, [0.45, 0.45]);
    for (let i = 0; i < 3; i++) {
      hold("open", 150, [0.45, 0.45], [0.55, 0.45]);
      hold("open", 150, [0.55, 0.45], [0.45, 0.45]);
    }
    expect(once()).toContain("wave");
    expect(once()).not.toContain("swipe-right");
  });

  it("a fist moved down scrolls down, in lines", () => {
    const { hold, events } = setup();
    hold("fist", 100, [0.5, 0.3]);
    hold("fist", 300, [0.5, 0.3], [0.5, 0.5]);
    hold("open", 100, [0.5, 0.5]);
    const lines = events.filter((e) => e.gesture === "fist-scroll" && e.phase === "move");
    const total = lines.reduce((sum, e) => sum + (e.lines ?? 0), 0);
    expect(total).toBeGreaterThanOrEqual(5);
    expect(events.at(-1)).toMatchObject({ gesture: "fist-scroll", phase: "end" });
  });

  it("the call sign held calls Eris, once", () => {
    const { hold, once } = setup();
    hold("call", 900);
    expect(once()).toEqual(["call"]);
  });

  it("a pointing hand drawing a circle says which way it went", () => {
    const { feed, once } = setup();
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * 2 * Math.PI;
      feed(hand("point", 0.5 + 0.12 * Math.cos(a), 0.45 + 0.12 * Math.sin(a)));
    }
    expect(once()).toEqual(["circle-cw"]);
  });

  it("two pinching hands spread apart", () => {
    const { feed, once } = setup();
    for (let i = 0; i < 12; i++) {
      const d = 0.08 + i * 0.015;
      feed(hand("pinch", 0.5 + d, 0.45, 0.1, "right"), hand("pinch", 0.5 - d, 0.45, 0.1, "left"));
    }
    expect(once()).toContain("spread");
    expect(once()).not.toContain("pinch");
  });

  it("a hand that drops out of view puts gestures to sleep at once; one that vanishes, later", () => {
    const dropped = setup();
    dropped.hold("open", 100, [0.5, 0.6]);
    dropped.hold("open", 150, [0.5, 0.6], [0.5, 0.95]);
    dropped.feed();
    expect(dropped.once()).toEqual(["hand-down"]);
    const vanished = setup();
    vanished.hold("open", 100);
    vanished.feed();
    expect(vanished.once()).toEqual([]);
    vanished.gap(3100);
    vanished.feed();
    expect(vanished.once()).toEqual(["hand-down"]);
  });

  it("does nothing for the shapes macOS reacts to", () => {
    const { hold, events } = setup();
    hold("victory", 1500);
    expect(events).toEqual([]);
  });

  it("follows the chosen hand first", () => {
    const events: GestureEvent[] = [];
    const r = new Recogniser({ hand: "left", sensitivity: 1 }, (e) => events.push(e));
    for (let t = 0; t < 200; t += FRAME_MS)
      r.feed(
        frame(t, hand("fist", 0.3, 0.45, 0.1, "right"), hand("point", 0.7, 0.45, 0.1, "left")),
      );
    expect(events[0]).toMatchObject({ gesture: "point", phase: "start" });
  });
});
