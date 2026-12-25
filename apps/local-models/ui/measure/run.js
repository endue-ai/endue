// One run of a model file: loaded cold with its settings, each prompt of prompts.json sent three
// times, the readings watched throughout, and the model unloaded whatever happened.
import { fetchJson } from "../http.js";
import { aliasOf } from "../local.js";
import { thrown } from "../say.js";
import { answer, contentOf } from "./ask.js";
import prompts from "./prompts.json" with { type: "json" };
import { median } from "./records.js";
import { createWatch, valueIn } from "./watch.js";

/**
 * @typedef {import("../library.js").LocalModel} LocalModel
 * @typedef {import("./records.js").Record} Record
 * @typedef {{ step: "load" | "unload" } | { step: "prompt", prompt: string, repeat: number, of: number }} Step
 */

export const ENGINE = "llama-server";
/** How often a load is asked whether it is ready: what its time is measured to. */
const READY_MS = 100;

/** Why a run ends without a record: memory was short before it, or its model went away. */
export class Failed extends Error {
  /** @param {"short" | "unloaded" | "engine"} reason @param {unknown} [cause] what ended the engine's answer */
  constructor(reason, cause) {
    super(cause instanceof Error ? cause.message : reason, { cause });
    this.reason = reason;
  }
}

/** The OS and its version. @param {import("../proc.js").Procs} procs @param {"mac" | "other"} platform */
async function osOf(procs, platform) {
  const [name, key] =
    platform === "mac" ? ["macOS", "kern.osproductversion"] : ["Linux", "kernel.osrelease"];
  const answer = await procs.run("sysctl", ["-n", key]).catch(() => undefined);
  const version = answer?.code === 0 ? answer.stdout.trim() : "";
  return /^\S+$/.test(version) ? `${name} ${version}` : null;
}

/** A prompt's repeats as one: the median of each number. @param {string} id @param {Awaited<ReturnType<typeof answer>>[]} repeats */
function middle(id, repeats) {
  const of = (/** @type {keyof (typeof repeats)[number]} */ key, digits = 0) =>
    Number(median(repeats.map((r) => r[key])).toFixed(digits));
  return {
    id,
    tokens: of("tokens"),
    generated: of("generated"),
    firstTokenMs: of("firstTokenMs"),
    promptPerSecond: of("promptPerSecond", 2),
    generationPerSecond: of("generationPerSecond", 2),
  };
}

/**
 * Measure a file. Undefined when the person stopped it; a run that memory stopped has a record too.
 * @param {{
 *   engine: import("../engine.js").Engine,
 *   procs: import("../proc.js").Procs,
 *   sockets: import("../http.js").Sockets,
 *   live: Pick<import("../live/live.js").Live, "look" | "platform">,
 *   clock: import("../live/reading.js").Clock,
 * }} deps
 * @param {{
 *   model: LocalModel,
 *   config: import("../engine.js").LoadConfig,
 *   estimateBytes: number,
 *   signal: AbortSignal,
 *   onStep: (step: Step) => void,
 * }} run
 * @returns {Promise<Record | undefined>}
 */
export async function runModel({ engine, procs, sockets, live, clock }, run) {
  const { model, config, signal, onStep } = run;
  const alias = aliasOf(model);
  /** The engines this run started: one, or one that has ended. */
  const mine = () => engine.list().filter((i) => i.measuring && i.path === model.path);
  /** @type {import("../engine.js").Instance | undefined} */
  let inst;
  let loaded = false;
  let critical = false;
  const stop = new AbortController();
  const end = () => stop.abort();
  signal.addEventListener("abort", end, { once: true });
  const watch = createWatch({
    clock,
    look() {
      inst ??= mine()[0];
      const { id = "", port = 0, pid, procId } = inst ?? {};
      return live.look(procId ? { server: { id, host: "127.0.0.1", port, pid } } : {}, stop.signal);
    },
    onCritical() {
      critical = true;
      end();
    },
  });
  /** @type {Pick<Record, "loadMs" | "prompts" | "contextTokens">} */
  const measured = { loadMs: null, prompts: [], contextTokens: null };
  /** @type {string | null} */
  let version = null;

  async function measure() {
    onStep({ step: "load" });
    const started = clock.now();
    watch.start();
    inst = await engine.load({
      path: model.path,
      alias,
      // It answers this run alone, whoever its settings let in.
      config: { ...config, lan: false },
      projector: model.projector,
      measuring: true,
      pollMs: READY_MS,
      signal: stop.signal,
    });
    loaded = true;
    measured.loadMs = Math.round(clock.now() - started);
    measured.contextTokens = config.ctx;
    const server = {
      sockets,
      base: `http://127.0.0.1:${inst.port}`,
      signal: stop.signal,
      clock,
    };
    const props = await fetchJson(sockets, `${server.base}/props`, { signal: stop.signal }).catch(
      () => undefined,
    );
    if (typeof props?.build_info === "string") version = props.build_info;
    // Where several requests share the context, each has its part of it.
    const context = Math.min(config.ctx, props?.default_generation_settings?.n_ctx || config.ctx);
    const { repeats: of, sampling } = prompts;
    for (const prompt of prompts.prompts) {
      const content = await contentOf(server, prompt, context);
      /** @type {Awaited<ReturnType<typeof answer>>[]} */
      const repeats = [];
      while (repeats.length < of) {
        onStep({ step: "prompt", prompt: prompt.id, repeat: repeats.length + 1, of });
        repeats.push(await answer(server, { model: alias, content, sampling }));
        await watch.now();
        stop.signal.throwIfAborted();
      }
      measured.prompts.push(middle(prompt.id, repeats));
    }
  }

  const before = await live.look({ conditions: true }, signal);
  const os = await osOf(procs, live.platform);
  if (signal.aborted) return undefined;
  if (valueIn(before.pressure) === "critical") throw new Failed("short");
  watch.take(before);
  /** @type {import("../live/reading.js").Readings | undefined} */
  let after;
  /** @type {unknown} */
  let error;
  try {
    await measure();
    after = await live.look({ conditions: true }, stop.signal);
  } catch (e) {
    error = e;
  }
  watch.stop();
  signal.removeEventListener("abort", end);
  const { state, error: died } = inst ?? {};
  onStep({ step: "unload" });
  await Promise.all(mine().map(({ id }) => engine.eject(id)));

  if (signal.aborted) return undefined;
  if (error && !critical) {
    if (!loaded) throw error;
    if (state === "stopped") throw new Failed("unloaded");
    if (died) throw thrown(/** @type {import("../engine.js").Instance} */ (inst));
    throw new Failed("engine", error);
  }
  after ??= await live.look({ conditions: true }, signal);
  return {
    at: new Date(clock.now()).toISOString(),
    outcome: critical ? "stopped" : "done",
    engine: { name: ENGINE, version },
    estimateBytes: Math.round(run.estimateBytes),
    ...measured,
    ...(critical ? { prompts: [] } : {}),
    memory: { ...watch.seen },
    gpu: inst?.gpu ?? null,
    conditions: {
      power: valueIn(before.power),
      thermalBefore: valueIn(before.thermal),
      thermalAfter: valueIn(after.thermal),
      os,
    },
  };
}
