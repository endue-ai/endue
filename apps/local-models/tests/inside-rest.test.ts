// @vitest-environment jsdom
// Inside at rest (ADR 0164): with nothing moving and no hand on it, it asks for no frame; out of
// sight it draws nothing; an input wakes it for a second. Under reduced motion nothing animates: no
// pulse, no flow, and each change (the ring, the candidates) is one draw.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import type { Pulse } from "../ui/inside/pace.js";
import { choicesOf } from "../ui/inside/source.js";
import { createInside } from "../ui/inside/view.js";
import { capsFor, frameQueue, mountWith } from "./inside-harness.js";
import { type Mounted, mountLive } from "./live-harness.js";

const mounts: Mounted[] = [];
const closers: (() => void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) close();
  document.body.replaceChildren();
  for (const m of mounts.splice(0)) await m.close();
});

/** A page whose sight the test changes. */
function pageStandIn() {
  let hidden = false;
  const heard = new Set<() => void>();
  return {
    hidden: () => hidden,
    onChange(fn: () => void) {
      heard.add(fn);
      return () => heard.delete(fn);
    },
    set(value: boolean) {
      hidden = value;
      for (const fn of heard) fn();
    },
  };
}

describe("Inside at rest", () => {
  it("with nothing to show it asks for no frame", async () => {
    const mounted = await mountWith(["small"]);
    mounts.push(mounted);
    const { app, clock } = mounted;
    const page = pageStandIn();
    const forced = capsFor("gl");
    const frames = frameQueue();
    const inside = createInside(app, { caps: forced.caps, clock, frame: frames.frame, page });
    closers.push(inside.close);
    document.body.append(inside.el);
    await inside.open();
    // The scene is drawn once, and nothing asks for another.
    expect(frames.run()).toBe(1);
    expect(forced.gl.frames()).toBe(1);
    expect(frames.waiting).toBe(0);

    // No answer and no input for a second, then ten seconds more: no frame is asked for.
    clock.advance(1000);
    const asked = frames.asked;
    for (let ms = 0; ms < 10_000; ms += 100) {
      clock.advance(100);
      frames.run();
    }
    expect(frames.asked).toBe(asked);
    expect(forced.gl.frames()).toBe(1);

    // Out of sight a change and an input draw nothing; back in sight, the change is drawn once.
    const canvas = inside.stage?.el;
    if (!canvas) throw new Error("no canvas");
    page.set(true);
    app.S.set({ candidates: true });
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(frames.waiting).toBe(0);
    expect(forced.gl.frames()).toBe(1);
    page.set(false);
    expect(frames.run()).toBe(1);
    expect(forced.gl.frames()).toBe(2);
    expect(frames.waiting).toBe(0);

    // An input asks for frames again, for a second after it, and then none.
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(frames.waiting).toBe(1);
    let drawn = 0;
    for (let ms = 0; ms < 3000; ms += 16) {
      drawn += frames.run();
      clock.advance(16);
    }
    expect(drawn).toBeGreaterThan(30);
    expect(drawn).toBeLessThan(80);
    expect(frames.waiting).toBe(0);
  });

  it("under reduced motion nothing is animated", async () => {
    const mounted = await mountLive({ servers: ["llama"] });
    mounts.push(mounted);
    const { app, clock, live } = mounted;
    const key = choicesOf(app.S.get()).find((c) => c.server?.kind === "openai")?.key;
    if (!key) throw new Error("no model");
    app.choose(key);
    app.S.set({ candidates: true });
    const root = document.createElement("div");
    root.dataset.motion = "reduce";
    const forced = capsFor("gl");
    const frames = frameQueue();
    const pulses: Pulse[] = [];
    const page = pageStandIn();
    const inside = createInside(Object.assign(app, { live }), {
      caps: forced.caps,
      clock,
      frame: frames.frame,
      page,
      root,
      onPulse: (p) => pulses.push(p),
    });
    closers.push(inside.close);
    document.body.append(inside.el);
    await inside.open(key);
    frames.run();
    // A token every 10 ms (100 a second, a flow's pace) and after each the frames it asked for.
    const steps: {
      draws: number;
      waiting: number;
      flow: number;
      moving: boolean;
      shown: number;
    }[] = [];
    app.S.onSignal("token", () => {
      clock.advance(10);
      const before = forced.gl.frames();
      frames.run();
      steps.push({
        draws: forced.gl.frames() - before,
        waiting: frames.waiting,
        flow: inside.pace.flow(),
        moving: inside.pace.moving(),
        shown: inside.el.querySelectorAll(".lm-in-candidate").length,
      });
    });
    await app.send("What is a transformer?");
    expect(steps.length).toBeGreaterThan(10);
    expect(pulses).toHaveLength(0);
    expect(steps.every((s) => s.flow === 0 && !s.moving)).toBe(true);
    // Each token is one step: one draw, and no frame asked after it.
    expect(steps.every((s) => s.draws === 1 && s.waiting === 0)).toBe(true);
    // The ring fills a token at a time and the candidates change with it.
    expect(inside.followed().used).toBe(steps.length);
    expect(steps.every((s) => s.shown === 5)).toBe(true);
  });
});
