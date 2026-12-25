// The run: a file loaded cold, the two prompts sent three times each with the fixed sampling, the
// readings taken throughout, and the model unloaded again.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import prompts from "../ui/measure/prompts.json";
import { fixture } from "./live-harness.js";
import {
  FIRST_MS,
  GIB,
  LOAD_MS,
  type Measuring,
  mountMeasure,
  SPEEDS,
  sysctl,
} from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

const words = (text: string) => text.split(/\s+/).length;

describe("a run", () => {
  it("a run against the made-up engine gives a record with every field", async () => {
    // The server's memory rises to 5 GiB while the prompts run, and falls again.
    const grown = [3, 4, 5, 4, 3, 3];
    mounted = await mountMeasure({
      llama: {
        onChat(n) {
          const { machine } = bridge;
          for (const process of machine.processes) process.rss = (grown[n] ?? 0) * 1024 ** 2;
          machine.outputs["/usr/sbin/sysctl"] = n === 2 ? sysctl(2, 1000) : sysctl(1);
          if (n === 5)
            machine.outputs["/usr/bin/pmset -g therm"] = fixture("pmset-therm-limited.txt");
        },
      },
    });
    const { app, bridge, chats, clock } = mounted;
    const config = mounted.config();
    const record = await mounted.run(config);

    const speeds = {
      generated: expect.any(Number),
      firstTokenMs: FIRST_MS,
      promptPerSecond: SPEEDS.prompt,
      generationPerSecond: SPEEDS.generation,
    };
    expect(record).toEqual({
      at: new Date(clock.now()).toISOString(),
      outcome: "done",
      engine: { name: "llama-server", version: "b6904-3f1a2c8" },
      estimateBytes: app.local.fitFor(mounted.file(), config).need,
      loadMs: LOAD_MS,
      prompts: [
        { id: "short", tokens: words(String(chats[0]?.messages[0]?.content)), ...speeds },
        { id: "long", tokens: words(String(chats[3]?.messages[0]?.content)), ...speeds },
      ],
      memory: {
        peakBytes: 5 * GIB,
        lowestFreeBytes: (1000 + 5000 + 75000) * 16384,
        pressure: "warning",
      },
      contextTokens: 8192,
      gpu: { layers: 37, of: 37 },
      conditions: {
        power: "ac",
        thermalBefore: "none",
        thermalAfter: "throttled",
        os: "macOS 26.1",
      },
    });

    // Loaded cold, once, with the load settings.
    const spawned = mounted.spawns("llama-server");
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.params.args).toEqual(expect.arrayContaining(["-c", "8192", "-ngl", "36"]));

    // Each prompt three times, nothing kept from one to the next, with the fixed sampling and seed.
    expect(prompts).toMatchObject({
      sampling: { temperature: 0, seed: 42, max_tokens: 128 },
      repeats: 3,
    });
    expect(chats).toHaveLength(6);
    for (const body of chats)
      expect(body).toMatchObject({ ...prompts.sampling, cache_prompt: false, stream: true });
    const said = chats.map((body) => body.messages[0]?.content ?? "");
    const [short, long] = prompts.prompts;
    expect(said.slice(0, 3)).toEqual([short?.text, short?.text, short?.text]);
    expect(new Set(said.slice(3)).size).toBe(1);
    expect(long?.share).toBe(0.5);
    expect(said[3]).toContain(long?.text);
    expect(words(said[3] ?? "") / 8192).toBeGreaterThan(0.49);
    expect(words(said[3] ?? "") / 8192).toBeLessThanOrEqual(0.5);

    // And unloaded.
    expect(mounted.engines()).toBe(0);
    expect(app.S.get().engines).toEqual([]);
    expect(app.S.get().measuring).toBeNull();
  });

  it("each speed is the median of three repeats", async () => {
    const prompt = [300, 100, 200, 900, 700, 800];
    const generation = [40, 61, 50, 20, 10, 30];
    mounted = await mountMeasure({
      llama: {
        speeds: (n) => ({ prompt: prompt[n] ?? 0, generation: generation[n] ?? 0 }),
      },
    });
    const record = await mounted.run();
    expect(record.prompts).toMatchObject([
      { id: "short", promptPerSecond: 200, generationPerSecond: 50 },
      { id: "long", promptPerSecond: 800, generationPerSecond: 20 },
    ]);
  });

  it("the same seed and settings give the same record", async () => {
    mounted = await mountMeasure();
    const config = mounted.config({ ctx: 4096 });
    const { at: first, ...one } = await mounted.run(config);
    const { at: second, ...two } = await mounted.run(config);
    expect(two).toEqual(one);
    expect(Date.parse(second)).toBeGreaterThan(Date.parse(first));
  });
});
