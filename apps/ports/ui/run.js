// Runs one of the system's programs to its end, by its full path, with no shell and under a scope that
// holds that program alone. One that takes too long, or that nobody waits for any more, is killed.

/** @typedef {import("./sampler.js").Clock} Clock */
/** @typedef {{ event: string, data: any }} Event */
/** @typedef {{ call(method: string, params: any): Promise<any>, onEvent(heard: (event: any) => void): () => void }} Bridge */
/** @typedef {{ program: string, env: Record<string, string>, args: (options?: any) => string[] }} Program */
/** What a program wrote, what it complained of, and its exit code; null when it was killed. */
/** @typedef {{ text: string, complained: boolean, log?: string, code: number | null }} Output */

const LIMIT_MS = 10_000;
const MAX_TEXT = 8 * 1024 * 1024;
const MAX_LOG = 4 * 1024;

/**
 * A program that did not run: the person said no, it is not there, or it failed. `cause` is the
 * system's own error, and `log` what the program wrote before it ended.
 */
export class Trouble extends Error {
  /**
   * @param {"refused" | "missing" | "failed"} kind @param {string} program
   * @param {{ cause?: unknown, log?: string }} [why]
   */
  constructor(kind, program, { cause, log = "" } = {}) {
    super(`${program}: ${kind}`, cause === undefined ? undefined : { cause });
    this.kind = kind;
    this.program = program;
    this.log = log;
  }
}

/** Why a program was killed: it took too long. */
export const late = (/** @type {string} */ program) =>
  Object.assign(new Error(`${program} did not end in ${LIMIT_MS / 1000} seconds`), {
    code: "timeout",
  });

const KINDS = /** @type {const} */ ({ permission_denied: "refused", not_found: "missing" });

/** @param {{ bridge: Bridge, clock: Clock }} deps */
export function createRunner({ bridge, clock }) {
  /** @type {Map<string, (event: Event) => void>} */
  const jobs = new Map();
  /** A short program's events may arrive before its spawn answers. @type {Event[]} */
  let early = [];
  let spawning = 0;

  const off = bridge.onEvent((event) => {
    if (event.event !== "proc.output" && event.event !== "proc.exit") return;
    const job = jobs.get(event.data.procId);
    if (job) job(event);
    else if (spawning > 0) early.push(event);
  });

  /** @param {Program} reader @param {object} options */
  async function spawn({ program, env, args }, options) {
    const scope = { permission: "proc:spawn", commands: [program] };
    try {
      const params = { command: program, args: args(options), env, scope };
      return (await bridge.call("proc.spawn", params)).procId;
    } catch (error) {
      const code = /** @type {{ code?: keyof typeof KINDS }} */ (error)?.code;
      throw new Trouble((code && KINDS[code]) ?? "failed", program, { cause: error });
    }
  }

  /** Start a program: its id, and what it wrote before that came. */
  async function start(/** @type {Program} */ reader, /** @type {object} */ options) {
    spawning += 1;
    try {
      const procId = await spawn(reader, options);
      return { procId, before: early.filter((event) => event.data.procId === procId) };
    } finally {
      spawning -= 1;
      if (spawning === 0) early = [];
    }
  }

  /**
   * @param {Program} reader @param {object} options what its `args` takes
   * @param {AbortSignal} signal
   * @returns {Promise<Output>}
   */
  async function run(reader, options, signal) {
    const { procId, before } = await start(reader, options);
    return new Promise((resolve) => {
      let text = "";
      let complained = false;
      let log = "";
      const decoder = new TextDecoder();
      const errors = new TextDecoder();
      const end = (/** @type {number | null} */ code) => {
        if (!jobs.delete(procId)) return;
        clock.clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        resolve({ text, complained, log, code });
      };
      const stop = () => {
        const scope = { permission: "proc:spawn", commands: [reader.program] };
        void bridge.call("proc.kill", { procId, signal: "kill", scope }).catch(() => {});
        end(null);
      };
      const timer = clock.setTimeout(stop, LIMIT_MS);
      signal.addEventListener("abort", stop, { once: true });
      jobs.set(procId, ({ event, data }) => {
        if (event === "proc.exit") end(data.code ?? null);
        else if (data.stream === "stderr") {
          complained = true;
          if (log.length < MAX_LOG) log += textOf(data, errors);
        } else if (text.length < MAX_TEXT) text += textOf(data, decoder);
      });
      for (const event of before) jobs.get(procId)?.(event);
      if (signal.aborted) stop();
    });
  }

  return { run, close: off };
}

/** @param {{ data: string, encoding?: string }} output @param {TextDecoder} decoder */
function textOf({ data, encoding }, decoder) {
  if (encoding !== "base64") return data;
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return decoder.decode(bytes, { stream: true });
}
