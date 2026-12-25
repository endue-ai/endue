// What the hands' HUD shows, without a page (ADR 0510): the bones it draws of a hand, the region of
// the camera that spans the screen, its sentence, and which gestures get a toast.
import { describe, expect, it } from "vitest";
import { resolveBindings } from "./bindings";
import { frame, hand } from "./hand-test";
import {
  BONES,
  bindingNameOf,
  drawnOf,
  regionOf,
  SURE,
  shapeOf,
  statusOf,
  toastOf,
} from "./hud-model";
import { Recogniser } from "./recognizer";
import type { GestureEvent } from "./types";

const map = resolveBindings([]);
const none = { hand: undefined, pose: "none" as const, pair: false, hold: 0 };

describe("drawnOf", () => {
  it("draws every bone and joint of a whole hand, in the picture's pixels", () => {
    const drawn = drawnOf(hand("open", 0.5, 0.5), 160, 120);
    expect(drawn.bones).toHaveLength(BONES.length);
    expect(drawn.joints).toHaveLength(21);
    expect(drawn.palm?.x).toBeGreaterThan(0);
    for (const p of drawn.joints) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(160);
      expect(p.y).toBeLessThanOrEqual(120);
    }
  });

  it("leaves out the joints the tracker is unsure of, and every bone that touches one", () => {
    const h = hand("open");
    const points = h.points.map((p, i) => (i === 8 || i === 12 ? { ...p, c: SURE - 0.01 } : p));
    const drawn = drawnOf({ ...h, points }, 160, 120);
    expect(drawn.joints).toHaveLength(19);
    // 7–8 and 11–12 go; the rest stay.
    expect(drawn.bones).toHaveLength(BONES.length - 2);
  });

  it("a hand found nowhere draws nothing and has no palm", () => {
    const h = hand("fist");
    const drawn = drawnOf({ ...h, points: h.points.map((p) => ({ ...p, c: 0 })) }, 160, 120);
    expect(drawn).toEqual({ bones: [], joints: [], palm: undefined });
  });

  it("a hand with fewer points than 21 draws what it has", () => {
    const h = hand("open");
    const drawn = drawnOf({ ...h, points: h.points.slice(0, 5) }, 160, 120);
    expect(drawn.joints).toHaveLength(5);
    expect(drawn.bones).toHaveLength(4);
  });
});

describe("regionOf", () => {
  it("marks the recogniser's region inside the picture", () => {
    const r = regionOf(160, 120);
    expect(r.x).toBeCloseTo(32);
    expect(r.y).toBeCloseTo(18);
    expect(r.x + r.w).toBeCloseTo(128);
    expect(r.y + r.h).toBeCloseTo(90);
  });
});

describe("statusOf and shapeOf", () => {
  it("says to raise a hand when none is in view, asleep or awake", () => {
    expect(statusOf(none, false)).toBe("noHand");
    expect(statusOf(none, true)).toBe("noHand");
    expect(shapeOf(none)).toBeUndefined();
  });

  it("asleep, says to hold a palm, then to keep it still while it is held", () => {
    const h = hand("open");
    expect(statusOf({ hand: h, pose: "point", pair: false, hold: 0 }, false)).toBe("asleep");
    expect(statusOf({ hand: h, pose: "open", pair: false, hold: 0 }, false)).toBe("asleep");
    expect(statusOf({ hand: h, pose: "open", pair: false, hold: 0.4 }, false)).toBe("holding");
    expect(statusOf({ hand: h, pose: "open", pair: false, hold: 0.4 }, true)).toBe("awake");
  });

  it("names two pinching hands over the followed hand's shape", () => {
    const h = hand("pinch");
    expect(shapeOf({ hand: h, pose: "none", pair: true, hold: 0 })).toBe("two");
    expect(shapeOf({ hand: h, pose: "pinch", pair: false, hold: 0 })).toBe("pinch");
    expect(statusOf({ hand: undefined, pose: "none", pair: true, hold: 0 }, true)).toBe("awake");
  });

  it("follows the recogniser: a held palm fills the hold, then wakes", () => {
    const r = new Recogniser({ hand: "right", sensitivity: 1 }, () => undefined);
    const holds: number[] = [];
    for (let t = 0; t < 1200; t += 33) {
      r.feed(frame(t, hand("open")));
      holds.push(r.look.hold);
    }
    expect(r.look.pose).toBe("open");
    expect(holds[0]).toBe(0);
    expect(holds.some((x) => x > 0 && x < 1)).toBe(true);
    expect(holds.at(-1)).toBe(1);
    for (let i = 1; i < holds.length; i++)
      expect(holds[i]).toBeGreaterThanOrEqual(holds[i - 1] ?? 0);
    r.feed(frame(1300));
    expect(r.look.hand).toBeUndefined();
    expect(statusOf(r.look, false)).toBe("noHand");
  });

  it("follows the recogniser: two pinching hands are a pair, and the hold is empty", () => {
    const r = new Recogniser({ hand: "right", sensitivity: 1 }, () => undefined);
    for (let t = 0; t < 200; t += 33) {
      r.feed(frame(t, hand("pinch", 0.4), hand("pinch", 0.6, 0.45, 0.1, "left")));
    }
    expect(r.look.pair).toBe(true);
    expect(r.look.hold).toBe(0);
    r.reset();
    expect(r.look).toEqual({ hand: undefined, pose: "none", pair: false, hold: 0 });
  });
});

describe("toastOf", () => {
  const ev = (gesture: GestureEvent["gesture"], phase: GestureEvent["phase"]): GestureEvent => ({
    gesture,
    phase,
  });

  it("asleep, only the gesture that wakes control gets one", () => {
    const wake = toastOf(ev("palm-hold", "once"), map.get("palm-hold"), { awake: true }, false);
    expect(wake).toEqual({ gesture: "palm-hold", binding: map.get("palm-hold") });
    expect(toastOf(ev("pinch", "once"), map.get("pinch"), undefined, false)).toBeUndefined();
    expect(
      toastOf(ev("swipe-left", "once"), map.get("swipe-left"), undefined, false),
    ).toBeUndefined();
  });

  it("awake, a gesture that happens once or starts gets one; its moves and its end none", () => {
    const pinch = toastOf(ev("pinch", "once"), map.get("pinch"), {}, true);
    expect(pinch?.gesture).toBe("pinch");
    const drag = map.get("pinch-drag");
    expect(toastOf(ev("pinch-drag", "start"), drag, {}, true)?.gesture).toBe("pinch-drag");
    expect(toastOf(ev("pinch-drag", "move"), drag, {}, true)).toBeUndefined();
    expect(toastOf(ev("pinch-drag", "end"), drag, {}, true)).toBeUndefined();
    const down = toastOf(ev("hand-down", "once"), map.get("hand-down"), { awake: false }, true);
    expect(down?.gesture).toBe("hand-down");
  });

  it("pointing that moves the pointer gets none, as the pointer shows it; rebound, it does", () => {
    expect(toastOf(ev("point", "start"), map.get("point"), {}, true)).toBeUndefined();
    const rebound = { gesture: "point" as const, action: "desk.shell.talk" };
    expect(toastOf(ev("point", "start"), rebound, {}, true)?.binding).toEqual(rebound);
  });

  it("awake, a gesture bound to nothing still says which gesture it read", () => {
    const t = toastOf(ev("circle-cw", "once"), map.get("circle-cw"), undefined, true);
    expect(t).toEqual({ gesture: "circle-cw", binding: undefined });
  });
});

describe("bindingNameOf", () => {
  it("names a hand action, a fill and a command apart", () => {
    expect(bindingNameOf({ gesture: "pinch", action: "pointer.click" })).toEqual({
      kind: "hand",
      action: "pointer.click",
    });
    expect(bindingNameOf(map.get("drag-edge-left") ?? { gesture: "wave", action: "" })).toEqual({
      kind: "fill",
      key: "fillLeft",
    });
    expect(bindingNameOf(map.get("flick-up") ?? { gesture: "wave", action: "" })).toEqual({
      kind: "fill",
      key: "fillFull",
    });
    expect(
      bindingNameOf({ gesture: "wave", action: "desk.windows.fill", args: { fill: "top" } }),
    ).toEqual({
      kind: "command",
      id: "desk.windows.fill",
    });
    expect(bindingNameOf({ gesture: "call", action: "desk.shell.talk" })).toEqual({
      kind: "command",
      id: "desk.shell.talk",
    });
  });
});
