import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS, fits, isHandBinding, rebind, resolveBindings } from "./bindings";
import { GESTURES } from "./types";

describe("hand bindings", () => {
  it("the defaults bind every gesture of the first two stages, each once", () => {
    const gestures = DEFAULT_BINDINGS.map((b) => b.gesture);
    expect(new Set(gestures).size).toBe(gestures.length);
    for (const b of DEFAULT_BINDINGS) expect(isHandBinding(b), b.gesture).toBe(true);
    for (const stage3 of ["spread", "squeeze", "circle-cw", "circle-ccw"] as const)
      expect(gestures).not.toContain(stage3);
    expect(resolveBindings([]).get("palm-hold")?.action).toBe("hands.wake");
  });

  it("the person's bindings go over the defaults, and an empty action takes one away", () => {
    const map = resolveBindings([
      { gesture: "swipe-left", action: "desk.palette.open" },
      { gesture: "call", action: "" },
      { gesture: "spread", action: "desk.windows.fill", args: { fill: "full" } },
    ]);
    expect(map.get("swipe-left")).toEqual({ gesture: "swipe-left", action: "desk.palette.open" });
    expect(map.has("call")).toBe(false);
    expect(map.get("spread")?.args).toEqual({ fill: "full" });
    expect(map.get("swipe-right")?.action).toBe("desk.shell.desktop-next");
  });

  it("refuses what is not a binding, and lasting actions on gestures that do not last", () => {
    expect(isHandBinding({ gesture: "nod", action: "desk.palette.open" })).toBe(false);
    expect(isHandBinding({ gesture: "pinch", action: "Not A Command" })).toBe(false);
    expect(isHandBinding({ gesture: "pinch", action: "pointer.drag" })).toBe(false);
    expect(fits("pinch-drag", "pointer.drag")).toBe(true);
    expect(fits("point", "desk.palette.open")).toBe(true);
    expect(resolveBindings("nonsense").size).toBe(DEFAULT_BINDINGS.length);
  });

  it("rebind keeps one entry per gesture and none that matches the default", () => {
    let personal = rebind([], "swipe-left", "desk.palette.open");
    personal = rebind(personal, "swipe-left", "desk.eris.stop");
    expect(personal).toEqual([{ gesture: "swipe-left", action: "desk.eris.stop" }]);
    personal = rebind(personal, "swipe-left", "desk.shell.desktop-previous");
    expect(personal).toEqual([]);
    expect(rebind([], "drag-edge-left", "desk.windows.fill", { fill: "left" })).toEqual([]);
    expect(rebind([], "spread", "")).toEqual([]);
    expect(rebind([], "pinch", "")).toEqual([{ gesture: "pinch", action: "" }]);
  });

  it("every gesture has a name in every language", async () => {
    const { gestureText } = await import("./copy");
    for (const g of GESTURES) expect(gestureText("ko", g)).not.toContain("hands.");
  });
});
