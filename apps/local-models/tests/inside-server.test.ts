// A model this computer has no file for is drawn from what its server states, and only that: the
// parts it states are drawn, every other part is an outline labelled so, and no part has a size.
import "./english";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeLlm } from "../dev/fake-llm.mjs";
import { createApp } from "../ui/app.js";
import { summaryOf } from "../ui/inside/card.js";
import { choicesOf, sceneFor } from "../ui/inside/source.js";
import { words } from "./english";
import { type NodeBridge, nodeBridge } from "./node-bridge.js";

let fake: Awaited<ReturnType<typeof startFakeLlm>>;
let bridge: NodeBridge;
beforeAll(async () => {
  fake = await startFakeLlm({ tokenMs: 0 });
  bridge = nodeBridge({
    remap: new Map([
      [11434, fake.ollamaPort],
      [8080, fake.openaiPort],
    ]),
  });
});
afterAll(async () => {
  bridge.close();
  await fake.close();
});

describe("a model without a file", () => {
  it("a model without a file draws what its server states and outlines the rest", async () => {
    const app = createApp(bridge, { storeDelayMs: 0, autoTitle: false });
    await app.start();
    const choices = choicesOf(app.S.get());
    const ollama = choices.find((c) => c.key.endsWith("|qwen3:8b"));
    const openai = choices.find((c) => c.server?.kind === "openai");
    if (!ollama || !openai) throw new Error(`no loaded models: ${choices.map((c) => c.key)}`);
    const said = String(words["inside.notStated"]);

    // Ollama states the blocks, their heads and the width, but not the feed-forward width or norms.
    const o = await sceneFor(ollama, { bridge: app.store.bridge, sockets: app.sockets });
    expect(o.source).toBe("server");
    expect(o.blocks).toBe(36);
    const attention = o.parts.filter((p) => p.kind === "attention");
    expect(attention).toHaveLength(36);
    for (const p of attention) expect(p).toMatchObject({ stated: true, heads: 32 });
    for (const p of o.parts.filter((x) => x.kind === "ffn" || x.kind === "norm"))
      expect(p.stated).toBe(false);
    // It says nothing of the vocabulary, so the embedding table's shape is not known.
    expect(o.parts.find((p) => p.kind === "embedding")?.stated).toBe(false);

    // llama.cpp's /v1/models states the width and the vocabulary, and no block.
    const m = await sceneFor(openai, { bridge: app.store.bridge, sockets: app.sockets });
    expect(m.parts.find((p) => p.kind === "embedding")).toMatchObject({
      stated: true,
      facts: [
        ["inside.fact.width", 5120],
        ["inside.fact.vocab", 131072],
      ],
    });
    expect(m.parts.find((p) => p.kind === "output")?.stated).toBe(true);
    for (const p of m.parts.filter((x) => ["attention", "ffn", "norm"].includes(x.kind))) {
      expect(p.stated).toBe(false);
      expect(p.block).toBeUndefined();
    }

    for (const scene of [o, m])
      for (const part of scene.parts) {
        expect(part.bytes).toBeUndefined();
        expect(part.tensors).toEqual([]);
        if (!part.stated) expect(summaryOf(part)).toContain(said);
        else expect(summaryOf(part)).not.toContain(said);
      }
  });
});
