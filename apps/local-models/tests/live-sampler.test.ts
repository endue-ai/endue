// When samples are taken, on an injected clock (ADR 0013): at the setting's pace while a model is
// loaded and the page is in sight, slower in an idle dock, never at rest and never two at once.
import { afterEach, describe, expect, it } from "vitest";
import { OPENAI_MODEL } from "../dev/fake-llm.mjs";
import { type Mounted, manifest, mountLive } from "./live-harness.js";
import { until } from "./node-bridge.js";

let mounted: Mounted | undefined;
afterEach(() => mounted?.close());

/** The seconds between the samples that started. */
const gaps = (starts: number[]) => starts.slice(1).map((at, i) => (at - (starts[i] ?? 0)) / 1000);

describe("the sampler", () => {
  it("nothing is taken at rest", async () => {
    const quiet = async (at: Mounted) => {
      const requests = at.fake.requests.length;
      const calls = at.bridge.calls.length;
      await at.pass(60_000);
      const made = at.bridge.calls.slice(calls).map((c) => c.method);
      expect(made.filter((m) => m === "proc.spawn" || m.startsWith("net."))).toEqual([]);
      expect(at.fake.requests.length).toBe(requests);
      expect(at.clock.pending()).toBe(0);
    };

    // No model is loaded: no server answers.
    mounted = await mountLive({ servers: [] });
    await mounted.begin();
    await quiet(mounted);
    expect(await mounted.live.status()).toMatchObject({ models: [] });
    await quiet(mounted);
    await mounted.close();

    // A model is loaded and the page is hidden: from the start, and put out of sight later.
    mounted = await mountLive();
    mounted.see("hidden");
    await mounted.begin();
    expect(mounted.live.latest()).toBeUndefined();
    await quiet(mounted);
    mounted.see("visible");
    await mounted.settle();
    await mounted.pass(2000);
    expect(mounted.starts.length).toBe(3);
    mounted.see("hidden");
    await quiet(mounted);
  });

  it("samples come at the setting's pace, and every five seconds for an idle dock", async () => {
    expect(manifest().contributes.settings["endue.local-models.sample"]).toMatchObject({
      kind: "integer",
      default: 1,
      minimum: 1,
      maximum: 10,
    });

    mounted = await mountLive({ servers: ["llama"] });
    await mounted.begin();
    await mounted.pass(5000);
    expect(gaps(mounted.starts)).toEqual([1, 1, 1, 1, 1]);
    for (const seconds of [3, 10]) {
      mounted.set(seconds);
      mounted.starts.splice(0, mounted.starts.length - 1);
      await mounted.pass(seconds * 3000);
      expect(gaps(mounted.starts)).toEqual([seconds, seconds, seconds]);
    }
    // What the core would never give is the default.
    for (const odd of [0, 11, 2.5, "4", null]) {
      mounted.set(odd);
      mounted.starts.splice(0, mounted.starts.length - 1);
      await mounted.pass(2000);
      expect(gaps(mounted.starts).at(-1)).toBe(1);
    }
    await mounted.close();

    mounted = await mountLive({ servers: ["llama"], seconds: 4 });
    await mounted.begin();
    await mounted.pass(8000);
    expect(gaps(mounted.starts)).toEqual([4, 4]);
    await mounted.close();

    mounted = await mountLive({
      servers: ["llama"],
      surface: "dock",
      seconds: 2,
      tokenMs: 20,
    });
    await mounted.begin();
    await mounted.pass(15_000);
    expect(gaps(mounted.starts)).toEqual([5, 5, 5]);
    const answer = await mounted.foreign(OPENAI_MODEL.id);
    await mounted.pass(5000);
    expect(mounted.live.latest()?.answering).toBe(true);
    mounted.starts.splice(0, mounted.starts.length - 1);
    await mounted.pass(6000);
    expect(gaps(mounted.starts)).toEqual([2, 2, 2]);
    await answer.cancel();
    while (mounted.live.latest()?.answering) await mounted.pass(2000);
    mounted.starts.splice(0, mounted.starts.length - 1);
    await mounted.pass(10_000);
    expect(gaps(mounted.starts)).toEqual([5, 5]);
  });

  it("a slow sample delays the next", async () => {
    mounted = await mountLive();
    const { begin, bridge, clock, fake, live, pass, settle, starts } = mounted;
    let most = 0;
    let ended = 0;
    live.on(() => {
      ended += 1;
    });
    const call = bridge.call;
    bridge.call = (method, params) => {
      const answer = call(method, params);
      most = Math.max(most, starts.length - ended);
      return answer;
    };
    await begin();
    await pass(1000);

    let release = () => {};
    fake.gate.wait = new Promise<void>((done) => {
      release = done;
    });
    const asked = fake.requests.length;
    clock.advance(1000);
    const held = starts.length;
    const slow = starts.at(-1) ?? 0;
    await until(() => fake.requests.length > asked);
    for (let ms = 250; ms <= 3500; ms += 250) {
      clock.advance(250);
      await new Promise((done) => setTimeout(done, 2));
      expect(live.busy()).toBe(true);
      expect(starts.length).toBe(held);
    }
    fake.gate.wait = undefined;
    release();
    await settle();

    // It took 3.5 seconds, so the next was due: it starts once this one ends, and the pace is back.
    expect((starts[held] ?? 0) - slow).toBe(3500);
    await pass(2000);
    expect(gaps(starts.slice(held))).toEqual([1, 1]);
    expect(most).toBe(1);
    expect(ended).toBe(starts.length);
  });
});
