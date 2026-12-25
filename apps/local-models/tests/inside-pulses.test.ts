// @vitest-environment jsdom
// An answer's pace in Inside: below 30 tokens a second each generated token is one pulse, started at
// the token's own time; above it the pulses merge into a flow as bright as the answer is fast.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import type { Pulse } from "../ui/inside/pace.js";
import { choicesOf } from "../ui/inside/source.js";
import { createInside } from "../ui/inside/view.js";
import { capsFor, frameQueue } from "./inside-harness.js";
import { type Mounted, mountLive } from "./live-harness.js";

const QUESTION = "What is a transformer?";
const page = { hidden: () => false, onChange: () => () => {} };

const mounts: Mounted[] = [];
afterEach(async () => {
  document.body.replaceChildren();
  for (const m of mounts.splice(0)) await m.close();
});

/** The window on the made-up llama.cpp server, its clock moved by `gap(i)` at token i, and Inside on its model. */
async function streaming(gap: (i: number) => number) {
  const mounted = await mountLive({ servers: ["llama"] });
  mounts.push(mounted);
  const { app, clock, live } = mounted;
  const key = choicesOf(app.S.get()).find((c) => c.server?.kind === "openai")?.key;
  if (!key) throw new Error("no model");
  app.choose(key);
  let i = 0;
  // Heard before Inside: each token arrives when the clock says.
  app.S.onSignal("token", () => clock.advance(gap(i++)));
  const pulses: Pulse[] = [];
  const frames = frameQueue();
  const inside = createInside(Object.assign(app, { live }), {
    caps: capsFor("gl").caps,
    clock,
    frame: frames.frame,
    page,
    onPulse: (p) => pulses.push(p),
  });
  document.body.append(inside.el);
  await inside.open(key);
  /** At each token, after Inside heard it: the flow's brightness and the context used. */
  const seen: { at: number; flow: number; used: number }[] = [];
  app.S.onSignal("token", () =>
    seen.push({ at: clock.now(), flow: inside.pace.flow(), used: inside.followed().used }),
  );
  return { app, inside, pulses, seen, frames };
}

describe("the pace of an answer", () => {
  it("N generated tokens are N pulses below 30 tokens a second", async () => {
    const { app, pulses, seen, inside } = await streaming(() => 50);
    await app.send(QUESTION);
    const n = seen.length;
    expect(n).toBeGreaterThan(30);
    expect(pulses).toHaveLength(n);
    expect(pulses.map((p) => p.at)).toEqual(seen.map((s) => s.at));
    // Each climbs in its token's time: 50 ms, 20 tokens a second; the first's pace is not known yet.
    expect(pulses.slice(1).every((p) => p.ms === 50)).toBe(true);
    expect(seen.every((s) => s.flow === 0)).toBe(true);
    // The context ring fills with use: a token more each time.
    expect(seen.map((s) => s.used)).toEqual(seen.map((_, i) => i + 1));
    expect(inside.followed().size).toBeGreaterThan(0);
  });

  it("above 30 tokens a second the flow is on and no pulse starts", async () => {
    const fast = 1000 / 60;
    const { app, pulses, seen, inside } = await streaming((i) => (i < 15 ? fast : 50));
    await app.send(QUESTION);
    const switched = seen[14]?.at ?? 0;
    const early = pulses.filter((p) => p.at <= switched);
    // The first token has no pace to judge; from the second the flow is on and no pulse starts.
    expect(early).toHaveLength(1);
    expect(seen.slice(1, 15).every((s) => s.flow > 0)).toBe(true);
    // Back under 30 a second the pulses return, a token each.
    const late = pulses.filter((p) => p.at > switched);
    expect(late.length).toBeGreaterThan(0);
    expect(late.length).toBeGreaterThan(seen.length - 15 - 8);
    expect(seen.at(-1)?.flow).toBe(0);
    // The faster, the brighter.
    const at60 = Math.max(...seen.slice(1, 15).map((s) => s.flow));
    inside.close();
    const faster = await streaming(() => 1000 / 110);
    await faster.app.send(QUESTION);
    const at110 = Math.max(...faster.seen.map((s) => s.flow));
    expect(at110).toBeGreaterThan(at60);
    expect(faster.pulses).toHaveLength(1);
    expect(pulses.length).toBeLessThan(seen.length);
  });
});
