// One sample: what every loaded model's server says of it, the memory its process holds, and the
// computer's own readings. Servers are read one after another. A model is loaded as My models counts
// it; a server whose answer says otherwise corrects that first.
import { modelKey, prettyName } from "../models.js";
import { ollamaOf, openaiOf } from "./answers.js";
import { readMachine } from "./machine.js";
import { createFollower } from "./process.js";
import { missing, REASONS } from "./reading.js";
import { llamaLook, llamaReadings, ollamaReadings, openaiReadings } from "./servers.js";

/**
 * @typedef {import("./reading.js").ModelReadings} ModelReadings
 * @typedef {import("./reading.js").Readings} Readings
 * @typedef {{ key: string, id: string, name: string }} Loaded
 * @typedef {{
 *   id: string,
 *   host: string,
 *   port: number,
 *   baseUrl: string,
 *   apiKey?: string,
 *   kind: "ollama" | "llama" | "openai",
 *   pid?: number,
 *   models: Loaded[],
 * }} Target
 */

/**
 * The servers with a loaded model, and the built-in engines that are ready but not listed yet.
 * @param {Pick<import("../state.js").State, "servers" | "models" | "engines">} state
 * @returns {Target[]}
 */
export function targetsOf({ servers, models, engines }) {
  const ready = engines.filter((engine) => engine.state === "ready");
  /** @type {Target[]} */
  const targets = [];
  for (const server of servers) {
    const { id, host, port, baseUrl, apiKey, managed } = server;
    const pid = ready.find((engine) => engine.id === id)?.pid;
    if (server.status !== "online" || (managed && !ready.some((e) => e.id === id))) continue;
    const loaded = models
      .filter((m) => m.serverId === id && m.loaded)
      .map((m) => ({ key: modelKey(m), id: m.id, name: m.name }));
    const kind =
      server.kind === "ollama"
        ? "ollama"
        : managed || server.flavor === "llama.cpp"
          ? "llama"
          : "openai";
    if (loaded.length) targets.push({ id, host, port, baseUrl, apiKey, kind, pid, models: loaded });
  }
  for (const { id, alias, port, pid } of ready)
    if (!targets.some((target) => target.id === id))
      targets.push({
        id,
        host: "127.0.0.1",
        port,
        baseUrl: `http://127.0.0.1:${port}`,
        kind: "llama",
        pid,
        models: [{ key: `${id}|${alias}`, id: alias, name: prettyName(alias) }],
      });
  return targets;
}

/**
 * @typedef {{
 *   model: Loaded,
 *   readings: Readings,
 *   answering?: boolean,
 *   look?: import("./servers.js").Look,
 * }} Said What a server says of one of its models.
 */

/**
 * @param {{
 *   app: Pick<import("../app.js").App, "S">,
 *   ask: import("./ask.js").Ask,
 *   run: import("./programs.js").Run,
 *   clock: import("./reading.js").Clock,
 *   platform: "mac" | "other",
 * }} deps
 */
export function createSample({ app: { S }, ask, run, clock, platform }) {
  const follow = createFollower({ run, clock, platform });
  /** The last look at each llama.cpp model. @type {Map<string, import("./servers.js").Look>} */
  let looks = new Map();

  /**
   * Correct which of a server's models are loaded, and the context Ollama loaded one with.
   * @param {string} id @param {Map<string, import("./answers.js").Running> | Set<string>} running
   */
  function correct(id, running) {
    const { models } = S.get();
    const wrong = new Set(
      models.filter((m) => m.serverId === id && Boolean(m.loaded) !== running.has(m.id)),
    );
    const ctxOf = (/** @type {string} */ name) =>
      (running instanceof Map ? running.get(name)?.ctx : undefined) ?? undefined;
    if (wrong.size)
      S.set({
        models: models.map((m) =>
          wrong.has(m) ? { ...m, loaded: !m.loaded, loadedCtx: ctxOf(m.id) } : m,
        ),
      });
  }

  /** @param {Target} target @param {Loaded} model @param {AbortSignal} signal @returns {Promise<Said | undefined>} */
  async function readLlama(target, model, signal) {
    // A server with several models reads the one named, and must not load it for that.
    const query = `?model=${encodeURIComponent(model.id)}&autoload=false`;
    const answers = await Promise.allSettled([
      ask(target, `/metrics${query}`, signal),
      ask(target, `/slots${query}`, signal),
    ]);
    if (answers.every((a) => a.status === "rejected")) return undefined;
    const [metrics, slots] = answers.map((a) => (a.status === "fulfilled" ? a.value : null));
    const at = clock.now();
    let look = llamaLook({ metrics, slots }, at);
    if (!look.slots?.some((slot) => typeof slot.ctx === "number")) {
      const props = await ask(target, `/props${query}`, signal).catch(() => null);
      look = llamaLook({ metrics, slots, props }, at);
    }
    return { model, look, ...llamaReadings(look, looks.get(model.key)) };
  }

  /** What a server says of its loaded models; undefined when it does not answer. @param {Target} target @param {AbortSignal} signal @returns {Promise<Said[] | undefined>} */
  async function readServer(target, signal) {
    if (target.kind === "llama") {
      /** @type {Said[]} */
      const said = [];
      for (const model of target.models) {
        const one = await readLlama(target, model, signal);
        if (!one) return undefined;
        said.push(one);
      }
      return said;
    }
    const ollama = target.kind === "ollama";
    /** @type {string | undefined} */
    let body;
    try {
      body = await ask(target, ollama ? "/api/ps" : "/v1/models", signal);
    } catch {
      return undefined;
    }
    const running = ollama ? ollamaOf(body) : openaiOf(body);
    if (!running) {
      const reason = body === undefined ? REASONS.server : REASONS.unreadable;
      return target.models.map((model) => ({ model, readings: noReadings(target, reason) }));
    }
    correct(target.id, running);
    const now = targetsOf(S.get()).find((t) => t.id === target.id);
    return (now?.models ?? []).map((model) => ({
      model,
      readings:
        running instanceof Map
          ? ollamaReadings(running.get(model.id), clock.now())
          : openaiReadings(),
    }));
  }

  /** @param {Target} target @param {AbortSignal} signal */
  async function readTarget(target, signal) {
    const said = await readServer(target, signal);
    if (signal.aborted || said?.length === 0) return [];
    // Nobody on the port of a server that does not answer says nothing of whose process it was.
    const process =
      said || target.pid !== undefined ? await follow(target, signal) : missing(REASONS.offline);
    const list = said ?? target.models.map((model) => ({ model, readings: undefined }));
    return list.map(({ model, readings, ...rest }) => ({
      ...rest,
      key: model.key,
      name: model.name,
      server: target.id,
      readings: {
        ...(readings ?? noReadings(target, REASONS.offline)),
        // Ollama runs a model in a process of its own: what listens is another, named as that.
        ...(target.kind === "ollama" ? { process } : { memory: process }),
      },
    }));
  }

  /**
   * Take one sample; undefined when it was given up.
   * @param {AbortSignal} signal @returns {Promise<import("./reading.js").Sample | undefined>}
   */
  return async function sample(signal) {
    const computer = readMachine({ run, clock, platform, signal });
    /** @type {(ModelReadings & Pick<Said, "answering" | "look">)[]} */
    const found = [];
    for (const target of targetsOf(S.get())) {
      if (signal.aborted) break;
      found.push(...(await readTarget(target, signal)));
    }
    const shared = await computer;
    if (signal.aborted) return undefined;
    looks = new Map();
    for (const { key, look } of found) if (look) looks.set(key, look);
    return {
      at: clock.now(),
      answering: found.some((m) => m.answering) || S.get().generating !== null,
      busy: found.filter((m) => m.answering).map((m) => m.key),
      models: found.map(({ key, name, server, readings }) => ({
        key,
        name,
        server,
        readings: { ...readings, ...shared },
      })),
    };
  };
}

/** Every reading a target's server would give, missing. @param {Target} target @param {string} reason @returns {Readings} */
const noReadings = (target, reason) => ({
  ...openaiReadings(reason),
  ...(target.kind === "ollama" ? { memory: missing(reason) } : {}),
});
