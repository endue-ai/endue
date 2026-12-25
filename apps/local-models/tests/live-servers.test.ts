// Each server kind's status answers, from the committed ones: what every reading is, and what a field
// that is not there, is not a number or is in a body cut short becomes.
import "./english";
import { describe, expect, it } from "vitest";
import { metricsOf, ollamaOf, openaiOf } from "../ui/live/answers.js";
import { REASONS, type Reading } from "../ui/live/reading.js";
import { llamaLook, llamaReadings, ollamaReadings, openaiReadings } from "../ui/live/servers.js";
import { catalog, fixture } from "./live-harness.js";

const AT = 1_000_000;
const answers = () => ({
  metrics: fixture("llama-metrics.txt"),
  slots: fixture("llama-slots.json"),
  props: fixture("llama-props.json"),
});
const missing = (id: string) => ({ missing: id });
const value = (reading: Reading | undefined) =>
  reading && "value" in reading ? reading.value : reading;

describe("a server's status answer", () => {
  it("reads each server kind's status answer from its fixture", () => {
    const first = llamaLook(answers(), AT);
    expect(llamaReadings(first)).toEqual({
      answering: true,
      readings: {
        generation: {
          value: 39.6,
          unit: "tokens/s",
          source: "llama.cpp /metrics predicted_tokens_seconds",
          at: AT,
        },
        prompt: {
          value: 812.4,
          unit: "tokens/s",
          source: "llama.cpp /metrics prompt_tokens_seconds",
          at: AT,
        },
        context: {
          value: 2210,
          unit: "tokens",
          source: "llama.cpp /slots n_prompt_tokens",
          at: AT,
        },
        contextSize: { value: 8192, unit: "tokens", source: "llama.cpp /slots n_ctx", at: AT },
        queue: {
          value: 2,
          unit: "requests",
          source: "llama.cpp /metrics requests_deferred",
          at: AT,
        },
      },
    });

    // Two seconds on, the same answer is 90 tokens longer: that is its speed, whatever the averages say.
    const longer = fixture("llama-slots.json").replace('"n_decoded": 150', '"n_decoded": 240');
    const next = llamaLook({ ...answers(), slots: longer }, AT + 2000);
    expect(llamaReadings(next, first).readings.generation).toEqual({
      value: 45,
      unit: "tokens/s",
      source: "llama.cpp /slots n_decoded",
      at: AT + 2000,
    });
    // Another request took the slot: its 30 tokens are all new.
    const other = longer.replace('"id_task": 118', '"id_task": 119').replace("240", "30");
    const after = llamaLook({ ...answers(), slots: other }, AT + 3000);
    expect(value(llamaReadings(after, next).readings.generation)).toBe(30);

    // The context size is /props' when no slot says it.
    const bare = fixture("llama-slots.json")
      .replaceAll('"n_ctx": 8192, ', "")
      .replaceAll('"n_ctx": 8192,', "");
    expect(
      llamaReadings(llamaLook({ ...answers(), slots: bare }, AT)).readings.contextSize,
    ).toEqual({ value: 8192, unit: "tokens", source: "llama.cpp /props n_ctx", at: AT });

    const ps = ollamaOf(fixture("ollama-ps.json"));
    expect([...(ps?.keys() ?? [])]).toEqual(["sample-chat:8b", "sample-embed:latest"]);
    const unknown = missing("live.missing.server");
    expect(ollamaReadings(ps?.get("sample-chat:8b"), AT)).toEqual({
      generation: unknown,
      prompt: unknown,
      context: unknown,
      contextSize: {
        value: 8192,
        unit: "tokens",
        source: "Ollama /api/ps context_length",
        at: AT,
      },
      queue: unknown,
      memory: { value: 6654289920, unit: "bytes", source: "Ollama /api/ps size", at: AT },
    });

    // Any other server states its models and nothing else; one it says is unloaded is not loaded.
    expect([...(openaiOf(fixture("openai-models.json")) ?? [])]).toEqual(["sample-7b-instruct"]);
    expect(openaiReadings()).toEqual({
      generation: unknown,
      prompt: unknown,
      context: unknown,
      contextSize: unknown,
      queue: unknown,
    });
    expect(catalog("en")["live.missing.server"]).toBe("This server does not report it");
  });

  it("a missing or malformed field is missing with its reason", () => {
    const { metrics, slots } = answers();
    const read = (patch: Partial<Record<keyof ReturnType<typeof answers>, string | null>>) =>
      llamaReadings(llamaLook({ ...answers(), ...patch }, AT)).readings;

    // A field left out.
    const without = metrics.replace(/^llamacpp:requests_deferred .*\n/m, "");
    expect(read({ metrics: without }).queue).toEqual(missing(REASONS.server));
    expect(value(read({ metrics: without }).generation)).toBe(39.6);
    expect(read({ slots: slots.replace(/"n_prompt_tokens": 2210,/, "") })).toMatchObject({
      context: missing(REASONS.server),
      contextSize: { value: 8192 },
    });

    // A field that is not a number: not a word, not a negative, not NaN.
    for (const bad of ["many", "-4", "NaN"]) {
      const odd = metrics.replace(/(requests_deferred) 2$/m, `$1 ${bad}`);
      expect(read({ metrics: odd }).queue).toEqual(missing(REASONS.unreadable));
      expect(value(read({ metrics: odd }).prompt)).toBe(812.4);
    }
    const word = slots.replace('"n_prompt_tokens": 2210', '"n_prompt_tokens": "2210"');
    expect(read({ slots: word })).toMatchObject({
      context: missing(REASONS.unreadable),
      contextSize: { value: 8192 },
      generation: { value: 39.6 },
    });

    // A body cut short: the half line at its end is no number, and what came before still reads.
    const cut = metrics.slice(0, metrics.indexOf("llamacpp:predicted_tokens_seconds 39.6") + 35);
    expect(cut.endsWith("llamacpp:predicted_tokens_seconds 3")).toBe(true);
    expect(metricsOf(cut)?.("prompt_tokens_seconds")).toBe(812.4);
    expect(read({ metrics: cut })).toMatchObject({
      prompt: { value: 812.4 },
      generation: missing(REASONS.unreadable),
      queue: missing(REASONS.unreadable),
      context: { value: 2210 },
    });
    expect(read({ slots: slots.slice(0, 200) })).toMatchObject({
      context: missing(REASONS.unreadable),
      contextSize: { value: 8192, source: "llama.cpp /props n_ctx" },
      prompt: { value: 812.4 },
    });

    // A zero average while a request is being answered says nothing about it; at rest it is one.
    const silent = metrics.replace("predicted_tokens_seconds 39.6", "predicted_tokens_seconds 0");
    expect(read({ metrics: silent }).generation).toEqual(missing(REASONS.first));
    const idle = silent.replace("requests_processing 1", "requests_processing 0");
    expect(value(read({ metrics: idle }).generation)).toBe(0);

    // Answers that are not there at all, and none that can be read.
    const { generation, prompt, context, contextSize, queue } = llamaReadings(
      llamaLook({}, AT),
    ).readings;
    for (const reading of [generation, prompt, context, contextSize, queue])
      expect(reading).toEqual(missing(REASONS.server));
    for (const body of [null, "", "{", "[]", "null", '{"models": 3}', '{"models": [7]}']) {
      expect(() =>
        llamaReadings(llamaLook({ metrics: body, slots: body, props: body }, AT)),
      ).not.toThrow();
      for (const reading of Object.values(read({ metrics: body, slots: body, props: body })))
        expect(reading).not.toHaveProperty("value");
      expect(ollamaOf(body)?.size ?? 0).toBe(0);
      expect(openaiOf(body)?.size ?? 0).toBe(0);
    }
    const odd = ollamaOf('{"models":[{"name":"a:1b","size":"big"}]}')?.get("a:1b");
    expect(ollamaReadings(odd, AT)).toMatchObject({
      memory: missing(REASONS.unreadable),
      contextSize: missing(REASONS.server),
    });
  });
});
