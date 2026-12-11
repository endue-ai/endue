import { describe, expect, it, vi } from "vitest";
import { Settings } from "../settings";
import { HANDS_ENABLED, resolveBindings } from "./bindings";
import { actOf, installHands } from "./control";
import { frame, hand } from "./hand-test";
import type { HandsFrame, HandsHost } from "./types";

const map = resolveBindings([]);

describe("actOf", () => {
  it("does nothing asleep but wake, and wakes once", () => {
    expect(actOf(map.get("pinch"), { gesture: "pinch", phase: "once" }, false)).toBeUndefined();
    expect(actOf(map.get("palm-hold"), { gesture: "palm-hold", phase: "once" }, false)).toEqual({
      awake: true,
    });
    expect(
      actOf(map.get("palm-hold"), { gesture: "palm-hold", phase: "once" }, true),
    ).toBeUndefined();
    expect(actOf(map.get("hand-down"), { gesture: "hand-down", phase: "once" }, true)).toEqual({
      awake: false,
    });
  });

  it("turns a drag into press, moves and release, and a command into a run", () => {
    const drag = map.get("pinch-drag");
    const at = { x: 0.2, y: 0.3 };
    expect(actOf(drag, { gesture: "pinch-drag", phase: "start", ...at }, true)?.pointer?.act).toBe(
      "press",
    );
    expect(actOf(drag, { gesture: "pinch-drag", phase: "move", ...at }, true)?.pointer?.act).toBe(
      "move",
    );
    expect(actOf(drag, { gesture: "pinch-drag", phase: "end", ...at }, true)?.pointer?.act).toBe(
      "release",
    );
    expect(
      actOf(map.get("drag-edge-left"), { gesture: "drag-edge-left", phase: "once" }, true),
    ).toEqual({
      command: { id: "desk.windows.fill", args: { fill: "left" } },
    });
    expect(
      actOf(map.get("fist-scroll"), { gesture: "fist-scroll", phase: "move", lines: -2 }, true)
        ?.pointer,
    ).toMatchObject({ act: "scroll", lines: -2 });
  });
});

function fakeHost() {
  let onFrame: ((f: HandsFrame) => void) | undefined;
  const pointer = vi.fn<HandsHost["pointer"]>(async () => {});
  const stop = vi.fn(async () => {});
  const host: HandsHost = {
    start: vi.fn(async (f) => {
      onFrame = f;
      return { stop };
    }),
    pointer,
  };
  return { host, pointer, stop, send: (f: HandsFrame) => onFrame?.(f) };
}

describe("installHands", () => {
  it("tracks only while enabled, wakes on a held palm, then clicks with a pinch", async () => {
    const settings = new Settings();
    const { host, pointer, stop, send } = fakeHost();
    const run = vi.fn();
    const off = installHands({ host, settings, run, notify: vi.fn(), language: () => "en" });
    expect(host.start).not.toHaveBeenCalled();
    settings.set(HANDS_ENABLED, true);
    await vi.waitFor(() => expect(host.start).toHaveBeenCalledTimes(1));
    let t = 0;
    const feed = (shape: Parameters<typeof hand>[0], ms: number) => {
      for (let end = t + ms; t < end; t += 33) send(frame(t, hand(shape)));
    };
    feed("pinch", 200);
    feed("open", 100);
    expect(pointer).not.toHaveBeenCalled();
    feed("open", 1200);
    feed("point", 200);
    feed("pinch", 150);
    feed("open", 100);
    await vi.waitFor(() => expect(pointer.mock.calls.map((c) => c[0])).toContain("click"));
    settings.set(HANDS_ENABLED, false);
    await vi.waitFor(() => expect(stop).toHaveBeenCalled());
    off();
  });

  it("a refused camera turns the switch off and says why", async () => {
    const settings = new Settings();
    const notify = vi.fn();
    const host: HandsHost = {
      start: vi.fn(async () => Promise.reject(new Error("denied"))),
      pointer: vi.fn(),
    };
    settings.set(HANDS_ENABLED, true);
    const off = installHands({ host, settings, run: vi.fn(), notify, language: () => "en" });
    await vi.waitFor(() => expect(notify).toHaveBeenCalled());
    expect(settings.get(HANDS_ENABLED)).toBe(false);
    off();
  });
});
