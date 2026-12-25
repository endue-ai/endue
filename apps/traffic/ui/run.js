// Runs one of the system's programs to its end, by its full path, with no shell and under a scope that
// holds that program alone. One that takes too long, or that nobody waits for any more, is killed.

/** @typedef {import("./sampler.js").Clock} Clock */
/** @typedef {{ event: string, data: any }} Event */
/** @typedef {{ call(method: string, params: any): Promise<any>, onEvent(heard: (event: any) => void): () => void }} Bridge */
/** @typedef {{ program: string, env: Record<string, string>, args: (options?: any) => string[] }} Program */
/**
 * What a program wrote, how many lines of complaint, its exit code (null when it was killed) and its
 * process id, when the desk knows it.
 * @typedef {{ text: string, complaints: number, code: number | null, pid: number | undefined }} Output
 */

const LIMIT_MS = 10_000;
const MAX_TEXT = 8 * 1024 * 1024;

/** A program that did not run: the person said no, it is not there, or it failed. */
export class Trouble extends Error {
  /** @param {"refused" | "missing" | "failed"} kind @param {string} program @param {unknown} [cause] */
  constructor(kind, program, cause) {
    super(`${program}: ${kind}`, { cause });
    this.kind = kind;
    this.program = program;
  }
}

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
      return await bridge.call("proc.spawn", { command: program, args: args(options), env, scope });
    } catch (error) {
      const code = /** @type {{ code?: keyof typeof KINDS }} */ (error)?.code;
      throw new Trouble((code && KINDS[code]) ?? "failed", program, error);
    }
  }

  /** Start a program: its ids, and what it wrote before those came. */
  async function start(/** @type {Program} */ reader, /** @type {object} */ options) {
    spawning += 1;
    try {
      const { procId, pid } = await spawn(reader, options);
      return { procId, pid, before: early.filter((event) => event.data.procId === procId) };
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
    const { procId, pid, before } = await start(reader, options);
    return new Promise((resolve) => {
      const text = { stdout: "", stderr: "" };
      const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
      const end = (/** @type {number | null} */ code) => {
        if (!jobs.delete(procId)) return;
        clock.clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        const complaints = text.stderr.split("\n").filter((line) => line.trim() !== "").length;
        resolve({ text: text.stdout, complaints, code, pid });
      };
      const stop = () => {
        const scope = { permission: "proc:spawn", commands: [reader.program] };
        void bridge.call("proc.kill", { procId, signal: "kill", scope }).catch(() => {});
        end(null);
      };
      const timer = clock.setTimeout(stop, LIMIT_MS);
      signal.addEventListener("abort", stop, { once: true });
      jobs.set(procId, ({ event, data }) => {
        if (event === "proc.exit") return end(data.code ?? null);
        const stream = data.stream === "stderr" ? "stderr" : "stdout";
        if (text[stream].length < MAX_TEXT) text[stream] += textOf(data, decoders[stream]);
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
