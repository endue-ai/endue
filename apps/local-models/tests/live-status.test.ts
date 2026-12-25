// @vitest-environment jsdom
// endue.local-models.status: the loaded models' readings with what gave each, the same ones the view
// shows for that sample.
import "./english";
import { afterEach, expect, it } from "vitest";
import { OPENAI_MODEL } from "../dev/fake-llm.mjs";
import { wireCommands } from "../ui/commands.js";
import { createPanels } from "../ui/live/panel.js";
import type { Reading, Sample } from "../ui/live/reading.js";
import { catalog, type Mounted, manifest, mountLive, words } from "./live-harness.js";

let mounted: Mounted | undefined;
afterEach(() => mounted?.close());

it("status answers the loaded models with their readings and each source", async () => {
  const declared = manifest().contributes.commands.find(
    (c: { id: string }) => c.id === "endue.local-models.status",
  );
  expect(declared).toMatchObject({ agent: true, readOnly: true });
  expect(declared.args).toEqual({ type: "object", properties: {}, additionalProperties: false });

  mounted = await mountLive({
    machine: {
      processes: [
        { pid: 5150, uid: 501, rss: 2048, listens: "127.0.0.1:8080" },
        { pid: 5151, uid: 501, rss: 4096, listens: "127.0.0.1:11434" },
      ],
    },
  });
  const { app, begin, clock, live, see, starts } = mounted;
  const handlers = new Map<string, (args?: unknown) => unknown>();
  wireCommands(
    { commands: { on: (id: string, run: () => unknown) => handlers.set(id, run) } },
    Object.assign(app, { live }),
  );
  const run = (name: string) => handlers.get(`endue.local-models.${name}`)?.({}) as Promise<never>;
  await begin();

  const status = (await run("status")) as Sample;
  expect(status.at).toBe(clock.now());
  const keys = ["127.0.0.1:11434|qwen3:8b", `127.0.0.1:8080|${OPENAI_MODEL.id}`];
  expect(status.models.map(({ key, name, server }) => [key, name, server])).toEqual([
    [keys[0], "Qwen3 8B", "127.0.0.1:11434"],
    [keys[1], expect.any(String), "127.0.0.1:8080"],
  ]);
  // The keys are the ones `models` gives for what is loaded.
  const listed = (await run("models")) as { models: { key: string; loaded: boolean }[] };
  expect(listed.models.filter((m) => m.loaded).map((m) => m.key)).toEqual(keys);

  const en = catalog("en");
  const [ollama, llama] = status.models.map((m) => m.readings);
  expect(ollama).toMatchObject({
    generation: { missing: en["live.missing.server"] },
    context: { missing: en["live.missing.server"] },
    memory: { unit: "bytes", source: "Ollama /api/ps size" },
    process: { value: 4096 * 1024, source: "/bin/ps, pid 5151" },
  });
  expect(llama).toMatchObject({
    contextSize: { value: 16384, source: "llama.cpp /slots n_ctx" },
    memory: { value: 2048 * 1024, source: "/bin/ps, pid 5150" },
    pressure: { value: "warning" },
    gpu: { value: 42, unit: "%" },
    power: { value: "battery" },
  });

  // Each reading is whole, and the view shows the same sources for the same sample.
  const panels = createPanels({ live, messages: await words(), motion: { run: () => () => {} } });
  expect(status.models).toHaveLength(2);
  for (const model of status.models) {
    const sources: string[] = [];
    for (const reading of Object.values<Reading>(model.readings)) {
      if ("missing" in reading) expect(Object.values(en)).toContain(reading.missing);
      else {
        expect(Object.keys(reading).sort()).toEqual(["at", "source", "unit", "value"]);
        expect(reading.at).toBe(status.at);
        sources.push(reading.source);
      }
    }
    const shown = [...panels.of("test", model.key).querySelectorAll("[data-source]")];
    expect(sources.length).toBeGreaterThan(5);
    expect(shown.map((el) => el.getAttribute("data-source")).sort()).toEqual(sources.sort());
  }

  // Asked while the page is out of sight, it takes one sample, and nothing follows it.
  see("hidden");
  const taken = starts.length;
  await mounted.pass(60_000);
  expect(starts.length).toBe(taken);
  const [again, twice] = (await Promise.all([run("status"), run("status")])) as Sample[];
  expect(again?.at).toBe(clock.now());
  expect(twice?.at).toBe(clock.now());
  expect(starts.length).toBe(taken + 1);
  await mounted.pass(60_000);
  expect(starts.length).toBe(taken + 1);
});
