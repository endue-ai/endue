// The built-in engine: a model file loaded by running llama.cpp's `llama-server` on a free local port
// with the person's load settings (context, GPU layers, threads, flash attention, cache type, memory
// locking), followed until it answers /health, then chatted with as any OpenAI-compatible server.
// Each loaded model is one process; ejecting it ends the process. Its log is kept for the window. The
// core keeps the process when the window sleeps or closes, so the next page takes the model up again,
// or ends it when it was loaded only to be measured.
import { fetchJson } from "./http.js";

/**
 * @typedef {{
 *   ctx: number,
 *   gpuLayers?: number,
 *   threads?: number,
 *   flashAttention?: boolean,
 *   cacheType?: "f16" | "q8_0" | "q4_0",
 *   mlock?: boolean,
 *   mmap?: boolean,
 *   batch?: number,
 *   parallel?: number,
 *   lan?: boolean,
 * }} LoadConfig
 * @typedef {{
 *   id: string,
 *   path: string,
 *   alias: string,
 *   port: number,
 *   config: LoadConfig,
 *   state: "starting" | "ready" | "failed" | "stopped",
 *   startedAt: number,
 *   error?: string,
 *   progress?: number,
 *   gpu?: { layers: number, of: number },
 *   measuring?: boolean,
 *   program?: string,
 *   pid?: number,
 *   procId?: string,
 *   own: Own,
 * }} Instance
 * @typedef {{
 *   log: string[],
 *   kill: (signal?: "term" | "kill") => Promise<boolean>,
 *   started: Promise<unknown>,
 *   gone: Promise<unknown>,
 *   ending?: Promise<void>,
 * }} Own What only the page that follows its process has: its log, what sends it a signal (false when
 *   it is gone), and when it started, ended and was ejected.
 * @typedef {Omit<Instance, "own">} Saved What the next page needs to take a model up.
 */

export const FIRST_PORT = 39281;
const LOG_LINES = 400;
/** How long a process asked to end has before it is killed, and how long a killed one is waited for. */
const END_MS = 4_000;

/** @returns {Own} */
const ownOf = () => ({
  log: [],
  kill: async () => false,
  started: Promise.resolve(),
  gone: Promise.resolve(),
});

/** Whether a promise settles in time. @param {Promise<unknown>} promise @param {number} ms */
function within(promise, ms) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const late = new Promise((r) => {
    timer = setTimeout(() => r(false), ms);
  });
  return Promise.race([promise.then(() => true), late]).finally(() => clearTimeout(timer));
}

/** The arguments llama-server gets for a model and its settings. @param {string} path @param {string} alias @param {number} port @param {LoadConfig} c @param {string} [projector] */
export function serverArgs(path, alias, port, c, projector) {
  const args = [
    "-m",
    path,
    "--alias",
    alias,
    "--host",
    c.lan ? "0.0.0.0" : "127.0.0.1",
    "--port",
    String(port),
  ];
  args.push("-c", String(c.ctx));
  if (c.gpuLayers !== undefined) args.push("-ngl", String(c.gpuLayers));
  if (c.threads) args.push("-t", String(c.threads));
  if (c.flashAttention !== undefined) args.push("-fa", c.flashAttention ? "on" : "off");
  if (c.cacheType && c.cacheType !== "f16")
    args.push("--cache-type-k", c.cacheType, "--cache-type-v", c.cacheType);
  if (c.batch) args.push("-b", String(c.batch));
  if (c.parallel) args.push("-np", String(c.parallel));
  if (c.mlock) args.push("--mlock");
  if (c.mmap === false) args.push("--no-mmap");
  if (projector) args.push("--mmproj", projector);
  args.push("--jinja", "--metrics");
  return args;
}

/** How far a load has come, from a line of llama-server's log (its dots, its stages). @param {string} line @param {number} was */
export function progressOf(line, was) {
  const stages = [
    [/server is listening|HTTP server listening.*model|model loaded/i, 1],
    [/llama_context|kv_cache|KV self size|graph_reserve|initializing slots/i, 0.8],
    [/buffer size|offloaded \d+\/\d+ layers/i, 0.55],
    [/llama_model_load|loading model|load_tensors|llama_model_loader/i, 0.15],
  ];
  for (const [re, at] of stages)
    if (/** @type {RegExp} */ (re).test(line)) return Math.max(was, /** @type {number} */ (at));
  return was;
}

/** Words for why llama-server stopped, from its last lines. @param {string[]} log @param {number | undefined} code */
export function failureOf(log, code) {
  const text = log.slice(-40).join("\n");
  if (/address already in use|bind.*failed/i.test(text)) return "The port was taken; try again.";
  if (
    /failed to (allocate|create).*buffer|out of memory|ggml_metal.*error|insufficient memory/i.test(
      text,
    )
  )
    return "Not enough memory for this model with these settings: lower the context or the GPU layers.";
  if (/(invalid|unknown|unsupported) model architecture|unknown model architecture/i.test(text))
    return "This engine does not know the model's architecture: update llama.cpp.";
  if (/failed to (open|read|load).*(model|gguf)|gguf_init_from_file/i.test(text))
    return "The model file could not be read.";
  const last = log.findLast((l) => /error|failed/i.test(l));
  return last
    ? last.replace(/^.*?(error|failed)/i, "$1").slice(0, 200)
    : `llama-server ended${code === undefined ? "" : ` (${code})`}.`;
}

/**
 * @param {{
 *   procs: import("./proc.js").Procs,
 *   sockets: import("./http.js").Sockets,
 *   program: () => string,
 *   onChange: (instances: Instance[]) => void,
 *   readyTimeoutMs?: number,
 *   endMs?: number,
 * }} deps
 */
export function createEngine(deps) {
  const { procs, sockets, program, onChange, readyTimeoutMs = 180_000, endMs = END_MS } = deps;
  /** @type {Map<string, Instance>} */
  const instances = new Map();
  const changed = () => onChange([...instances.values()]);

  /** Whether anything answers on a port. @param {number} port */
  const answers = (port) =>
    sockets
      .connect({ host: "127.0.0.1", port, timeoutMs: 600 })
      .then((s) => {
        s.close();
        return true;
      })
      .catch(() => false);

  /** A port nothing answers on, from FIRST_PORT up. */
  async function freePort() {
    const taken = new Set([...instances.values()].map((i) => i.port));
    for (let port = FIRST_PORT; port < FIRST_PORT + 64; port++)
      if (!taken.has(port) && !(await answers(port))) return port;
    throw new Error("No free port from 39281 to 39344");
  }

  /** End an instance's process: ask it to, then kill it. @param {Instance} inst */
  async function end({ own }) {
    await own.started.catch(() => {});
    if ((await own.kill("term")) && !(await within(own.gone, endMs)) && (await own.kill("kill")))
      await within(own.gone, endMs);
  }

  /** Poll /health until the model answers, the process ends, or time runs out. @param {Instance} inst @param {number} [pollMs] */
  async function untilReady(inst, pollMs = 400) {
    const until = inst.startedAt + readyTimeoutMs;
    while (Date.now() < until) {
      if (inst.state !== "starting") return;
      const ok = await fetchJson(sockets, `http://127.0.0.1:${inst.port}/health`, {
        timeoutMs: 1000,
      })
        .then((h) => h?.status === "ok" || h?.status === undefined)
        .catch(() => false);
      if (ok && inst.state === "starting") {
        inst.state = "ready";
        inst.progress = 1;
        changed();
        return;
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
    if (inst.state === "starting") {
      inst.state = "failed";
      inst.error = "The model did not finish loading in time.";
      await end(inst);
      changed();
    }
  }

  /** What a model's process says and its end, into its instance. @param {Instance} inst */
  const listening = (inst) => {
    let ticks = 0;
    const { log } = inst.own;
    /** @type {(value?: unknown) => void} */
    let gone = () => {};
    inst.own.gone = new Promise((r) => {
      gone = r;
    });
    return {
      /** @param {string} _stream @param {string} text */
      onLine: (_stream, text) => {
        log.push(text);
        if (log.length > LOG_LINES) log.splice(0, log.length - LOG_LINES);
        const gpu = /offloaded (\d+)\/(\d+) layers to GPU/.exec(text);
        if (gpu) inst.gpu = { layers: Number(gpu[1]), of: Number(gpu[2]) };
        const next = progressOf(text, inst.progress ?? 0);
        if (next !== inst.progress || ++ticks % 20 === 0) {
          inst.progress = next;
          changed();
        }
      },
      /** @param {number | undefined} code */
      onExit: (code) => {
        gone();
        if (inst.state === "stopped" || inst.state === "failed") return;
        inst.error =
          inst.state === "ready"
            ? `The engine stopped${code ? ` (${code})` : ""}.`
            : failureOf(log, code);
        inst.state = "failed";
        changed();
      },
    };
  };

  /**
   * Take up the models a page before this one loaded: the ready ones that still answer, and those
   * still loading, whose promises it answers. One it was measuring or ejecting is ended.
   * @param {Saved[]} saved
   */
  async function adopt(saved) {
    const alive = await Promise.all(
      saved.map(async (s) => s.measuring || s.state !== "ready" || (await answers(s.port))),
    );
    const found = saved.filter((_, i) => alive[i]);
    /** @type {Instance[]} */
    const taken = found.map((s) => ({ ...s, own: ownOf() }));
    for (const inst of taken) {
      instances.set(inst.id, inst);
      const { procId = "", program: command = "llama-server" } = inst;
      inst.own.kill = procs.follow(procId, command, listening(inst));
      if (inst.measuring || inst.state === "stopped") void eject(inst.id);
    }
    changed();
    return taken.filter((inst) => inst.state === "starting").map((inst) => untilReady(inst));
  }

  /**
   * Load a model file; resolves once it answers, or rejects with why it did not. One loaded to be
   * measured is for nobody else. Giving it up with `signal` ejects it first.
   * @param {{ path: string, alias: string, config: LoadConfig, projector?: string, measuring?: boolean, pollMs?: number, signal?: AbortSignal }} o
   * @returns {Promise<Instance>}
   */
  async function load(o) {
    const port = await freePort();
    if (o.signal?.aborted) throw new Error("The model did not load.");
    const id = `127.0.0.1:${port}`;
    const command = program();
    /** @type {Instance} */
    const inst = {
      id,
      path: o.path,
      alias: o.alias,
      port,
      config: o.config,
      state: "starting",
      startedAt: Date.now(),
      progress: 0.05,
      program: command,
      ...(o.measuring ? { measuring: true } : {}),
      own: ownOf(),
    };
    instances.set(id, inst);
    const giveUp = () => void eject(id);
    o.signal?.addEventListener("abort", giveUp, { once: true });
    // No shell expands "~": a file under the home folder is named from there, the home folder the cwd.
    const home = (/** @type {string | undefined} */ p) => (p?.startsWith("~/") ? p.slice(2) : p);
    inst.own.started = procs
      .start(
        command,
        serverArgs(home(o.path) ?? o.path, o.alias, port, o.config, home(o.projector)),
        {
          ...(o.path.startsWith("~/") ? { cwd: "~" } : {}),
          ...listening(inst),
        },
      )
      .then(({ kill, pid, procId }) => {
        inst.own.kill = kill;
        Object.assign(inst, { pid, procId });
      });
    changed();
    try {
      await inst.own.started;
      changed();
      await untilReady(inst, o.pollMs);
    } catch (error) {
      const code = /** @type {{ code?: string }} */ (error)?.code;
      inst.error =
        code === "not_found"
          ? "llama-server is not installed: install llama.cpp (for example `brew install llama.cpp`), or set where it is in Settings."
          : `Could not start llama-server: ${error instanceof Error ? error.message : error}`;
      if (inst.state !== "stopped") inst.state = "failed";
      changed();
    } finally {
      o.signal?.removeEventListener("abort", giveUp);
    }
    await inst.own.ending;
    if (inst.state === "stopped") throw new Error("The model was ejected before it was ready.");
    if (inst.state !== "ready") throw new Error(inst.error ?? "The model did not load.");
    return inst;
  }

  /** End a loaded model's process; resolves once it is gone. @param {string} id */
  async function eject(id) {
    const inst = instances.get(id);
    if (!inst) return;
    inst.state = "stopped";
    changed();
    inst.own.ending ??= end(inst).then(() => {
      instances.delete(id);
      changed();
    });
    await inst.own.ending;
  }

  return {
    load,
    adopt,
    eject,
    /** Forget a failed load. @param {string} id */
    dismiss(id) {
      if (instances.get(id)?.state === "failed") instances.delete(id);
      changed();
    },
    list: () => [...instances.values()],
    /** @param {string} id */
    get: (id) => instances.get(id),
  };
}

/** @typedef {ReturnType<typeof createEngine>} Engine */
