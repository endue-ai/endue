// @vitest-environment jsdom
// The first run's orb over the shell's body (ADR 0605): one body a sphere, her colours read again when
// the desk's theme changes, and a passing state (thinking, a heads-up) gives way to the one before it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOrb } from "../ui/orb.js";

let frames: Map<number, FrameRequestCallback>;
let next = 0;

beforeEach(() => {
  frames = new Map();
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => null,
  });
  Object.defineProperty(Element.prototype, "animate", { configurable: true, value: () => ({}) });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    next += 1;
    frames.set(next, callback);
    return next;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  document.body.innerHTML = '<div id="sphere" class="sphere"></div>';
});

afterEach(() => vi.unstubAllGlobals());

/** Run every frame asked for so far, at `now`. */
function step(now: number) {
  const due = [...frames.values()];
  frames.clear();
  for (const callback of due) callback(now);
}

const timeline = () => ({
  add: (animation: unknown) => animation,
  at: (_ms: number, fn: () => void) => fn(),
});
const sphere = () => document.getElementById("sphere") as HTMLElement;

describe("the first run's orb", () => {
  it("stops the body it replaces, so one body draws a sphere", () => {
    buildOrb(document, timeline(), sphere(), { arrival: true });
    step(16);
    expect(frames.size).toBe(1);
    buildOrb(document, timeline(), sphere(), { assembled: true });
    step(32);
    // Only the new body asks for frames: the one Skip intro replaced has stopped.
    expect(frames.size).toBe(1);
    expect(sphere().querySelectorAll(".eris-body")).toHaveLength(1);
  });

  it("reads her colours again when the desk's theme reaches or changes the page", async () => {
    const orb = buildOrb(document, timeline(), sphere(), {});
    const restyle = vi.spyOn(orb.body, "restyle");
    document.documentElement.style.setProperty("--desk-eris", "#e8c98a");
    document.documentElement.dataset.scheme = "light";
    await new Promise((resolve) => setTimeout(resolve, 0));
    step(16);
    expect(restyle).toHaveBeenCalled();
  });

  it("goes back to listening after thinking or a heads-up, not to rest", () => {
    const orb = buildOrb(document, timeline(), sphere(), {});
    const set = vi.spyOn(orb.body, "set");
    orb.listen(0);
    orb.think(0);
    orb.think(0, false);
    expect(set).toHaveBeenLastCalledWith("listening");
    orb.headsUp(0);
    orb.headsUp(0, false);
    expect(set).toHaveBeenLastCalledWith("listening");
    orb.listen(0, false);
    orb.think(0);
    orb.think(0, false);
    expect(set).toHaveBeenLastCalledWith("idle");
  });
});
