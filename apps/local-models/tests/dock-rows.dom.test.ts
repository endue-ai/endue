// @vitest-environment jsdom
// The dock's rows: one per loaded model, with the numbers endue.local-models.status answers for the
// same sample, and nothing about who is asking.
import "./english";
import { afterEach, expect, it } from "vitest";
import type { Sample } from "../ui/live/reading.js";
import { type MountedDock, mountDock, OLLAMA_KEY } from "./dock-harness.js";

let mounted: MountedDock | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

const numberIn = (r: unknown) =>
  r && typeof r === "object" && "value" in r ? String((r as { value: unknown }).value) : "";

it("two loaded models are two rows whose numbers equal status at the same sample", async () => {
  mounted = await mountDock({
    machine: { processes: [{ pid: 5150, uid: 501, rss: 2048, listens: "127.0.0.1:8080" }] },
  });
  const { app, begin, live, row, rowKeys, pass } = mounted;
  await begin();
  await pass(5000);
  const status = (await live.status()) as Sample;
  expect(status.models).toHaveLength(2);
  expect(rowKeys()).toEqual(status.models.map((m) => m.key));
  expect(rowKeys()).toContain(OLLAMA_KEY);
  for (const model of status.models) {
    const el = row(model.key);
    if (!el) throw new Error(`no row for ${model.key}`);
    const read = (name: string) =>
      el.querySelector<HTMLElement>(`[data-reading="${name}"]`)?.dataset.value;
    expect(el.querySelector(".lm-dock-name")?.textContent).toBe(model.name);
    expect(read("generation")).toBe(numberIn(model.readings.generation));
    expect(read("context")).toBe(numberIn(model.readings.context));
    expect(read("memory")).toBe(numberIn(model.readings.memory));
    expect(read("pressure")).toBe(numberIn(model.readings.pressure));
    // A line of the last minute, a context bar and a memory bar against the computer's memory.
    expect(el.querySelector("svg.lm-spark")).not.toBeNull();
    expect(el.querySelectorAll("[role=meter]")).toHaveLength(2);
    // Nothing says who is asking: the servers do not say.
    expect(el.textContent).not.toMatch(/asked by|caller|client/i);
  }
  // Each row has its model's quantisation: the one its file's name says for llama.cpp, the one
  // the server lists for Ollama.
  const quantIn = (key: string) => row(key)?.querySelector(".lm-dock-quant")?.textContent;
  const llama = status.models.find((m) => m.key !== OLLAMA_KEY);
  expect(quantIn(llama?.key ?? "")).toMatch(/^(Q\d|F16|BF16|IQ)/);
  const models: { serverId: string; id: string; quant?: string }[] = app.S.get().models;
  const listed = models.find((m) => `${m.serverId}|${m.id}` === OLLAMA_KEY)?.quant;
  expect(listed).toBeTruthy();
  expect(quantIn(OLLAMA_KEY)).toBe(listed);
});
