import { t } from "./strings/index.js";
// Runs a client through the bridge: `proc.spawn` without a shell, output gathered from `proc.output`
// by process id until `proc.exit`, one ask with `perm.request` when the grant is missing, and a
// second try with the usual install folders on PATH when the program is not found. Stopping (a
// cancel, the timeout, enough rows, too much output) sends SIGINT first, which makes mysql cancel
// the query on the server and sqlite3 interrupt it, then SIGKILL a second later: the mysql
// client carries on with the next statement when a killed query does not fail (SLEEP() returns 1).
// On Windows the core ends a child whatever the signal (no SIGINT reaches a process without a
// console), so there one kill is sent at once.
// A non-zero exit is not an error here: the engine reads what the client said. A long program
// (pg_dump, features/backup/) is heard as it writes and cancelled by its own signal.

/**
 * @typedef {import("@endue-ai/app-sdk").AppBridge} AppBridge
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {import("./engines/common.js").Invocation} Invocation
 * @typedef {import("./engines/common.js").Outcome} Outcome
 * @typedef {{ chunks: Uint8Array[], size: number }} Sink
 * @typedef {{
 *   out: Sink, err: Sink, take(data: { stream: string, data: string, encoding: "utf8" | "base64" }): void,
 *   stop(flag: "stopped" | "cancelled" | "timedOut" | "overflow"): void,
 *   settle(data: { code?: number | null, signal?: string | null }): void,
 * }} Job
 */

export const OUTPUT_LIMIT = 64 * 1024 * 1024;
export const GRACE_MS = 1000;
const EARLY_PROCS = 32;
/** Characters of base64 or text: more bytes than OUTPUT_LIMIT, so a job fed them overflows. */
const EARLY_LIMIT = 2 * OUTPUT_LIMIT;

/** The client could not start: it is missing, not allowed, or the desk cannot run programs. */
export class RunError extends Error {
  /**
   * @param {string} message
   * @param {"missing" | "refused" | "client"} kind
   */
  constructor(message, kind) {
    super(message);
    this.name = "RunError";
    this.kind = kind;
  }
}

/**
 * @param {Pick<AppBridge, "call" | "onEvent">} bridge
 * @param {{
 *   onBusy?(running: number): void,
 *   platform?: import("./clients.js").Platform,
 *   searchPath?(): string,
 *   now?(): number,
 *   setTimer?(fn: () => void, ms: number): unknown,
 *   clearTimer?(timer: unknown): void,
 * }} [options] `searchPath` is the PATH tried when a program is not found on the desk's own;
 *   `platform` how a program is stopped (Windows: one kill).
 */
export function createRunner(bridge, options = {}) {
  const onBusy = options.onBusy ?? (() => {});
  const killAtOnce = options.platform === "windows";
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ??
    ((timer) => clearTimeout(/** @type {ReturnType<typeof setTimeout>} */ (timer)));
  /** @type {Map<string, Job>} */
  const jobs = new Map();
  /** Spawns not answered yet: only theirs can write before their job is known. */
  let spawning = 0;
  /** What processes of no known job wrote meanwhile. */
  /** @type {Map<string, { events: BridgeEvent[], size: number }>} */
  const early = new Map();
  /** Programs found only with the search path, so later runs use it at once. */
  const onSearchPath = new Set();

  const feed = (/** @type {Job} */ job, /** @type {BridgeEvent} */ event) => {
    if (event.event === "proc.output") job.take(event.data);
    else if (event.event === "proc.exit") job.settle(event.data);
  };

  bridge.onEvent((event) => {
    if (event.event !== "proc.output" && event.event !== "proc.exit") return;
    const job = jobs.get(event.data.procId);
    if (job) {
      feed(job, event);
      return;
    }
    if (spawning === 0) return;
    const kept = early.get(event.data.procId) ?? { events: [], size: 0 };
    early.set(event.data.procId, kept);
    if (event.event === "proc.exit") kept.events.push(event);
    else if (kept.size <= EARLY_LIMIT) {
      kept.events.push(event);
      kept.size += event.data.data.length;
    }
    const oldest = early.keys().next().value;
    if (early.size > EARLY_PROCS && oldest !== undefined) early.delete(oldest);
  });

  /** A spawn answered. */
  const spawned = () => {
    spawning--;
    if (spawning === 0) early.clear();
  };

  /**
   * Start the client once; ask once for a missing grant; try the search path once for a missing
   * program.
   * @param {Invocation} invocation
   */
  const spawn = async (invocation, quiet = false) => {
    const { command } = invocation;
    const scope = { permission: /** @type {const} */ ("proc:spawn"), commands: [command] };
    const withPath = (/** @type {boolean} */ use) => {
      const path = options.searchPath?.() ?? "";
      const env =
        use && path && !invocation.env.PATH ? { ...invocation.env, PATH: path } : invocation.env;
      return {
        command,
        args: invocation.args,
        env,
        ...(invocation.cwd ? { cwd: invocation.cwd } : {}),
        scope: { ...scope, commands: [command] },
      };
    };
    let usePath = onSearchPath.has(command);
    let asked = false;
    for (;;) {
      try {
        const answer = await bridge.call("proc.spawn", withPath(usePath));
        if (usePath) onSearchPath.add(command);
        return answer;
      } catch (error) {
        const code = codeOf(error);
        if (code === "unsupported")
          throw new RunError(t("run.thisDeskCannotRunProgramsYet"), "client");
        if (code === "not_found" && !usePath && options.searchPath?.()) {
          usePath = true;
          continue;
        }
        if (code === "not_found")
          throw new RunError(
            t("run.wasNotFoundInstallItOr", { command: String(command) }),
            "missing",
          );
        if (code !== "permission_denied" || asked || quiet)
          throw new RunError(
            t("run.couldNotRun", { command: String(command), code: String(code) }),
            "refused",
          );
      }
      asked = true;
      const decision = await bridge
        .call("perm.request", {
          permission: scope,
          reason: invocation.reason ?? `To run ${command}, the database client`,
        })
        .catch(() => ({ granted: false }));
      if (!decision.granted)
        throw new RunError(t("run.notAllowedToRun", { command: String(command) }), "refused");
    }
  };

  const kill = (
    /** @type {string} */ procId,
    /** @type {string} */ command,
    /** @type {"int" | "kill"} */ signal,
  ) =>
    bridge
      .call("proc.kill", {
        procId,
        signal,
        scope: { permission: "proc:spawn", commands: [command] },
      })
      .catch(() => {});

  /**
   * Run the client and resolve with what it wrote and how it ended.
   * @param {Invocation} invocation
   * @param {{ timeoutMs?: number, quiet?: boolean, signal?: AbortSignal, onOutput?(stream: "stdout" | "stderr", text: string): void }} [runOptions]
   *   `timeoutMs` 0 or absent waits as long as it takes; `signal` cancels this run alone;
   *   `onOutput` hears each stream's text as it comes (a long program's progress).
   * @returns {Promise<Outcome>}
   */
  const run = async (invocation, runOptions = {}) => {
    const started = now();
    spawning++;
    const { procId } = await spawn(invocation, runOptions.quiet).catch((error) => {
      spawned();
      throw error;
    });
    const timeoutMs = runOptions.timeoutMs ?? 0;
    const { signal, onOutput } = runOptions;
    return new Promise((resolve) => {
      const flags = { stopped: false, cancelled: false, timedOut: false, overflow: false };
      /** @type {unknown[]} */
      const timers = [];
      let stopping = false;
      const decoder = new TextDecoder("utf-8");
      const heard = { stdout: new TextDecoder("utf-8"), stderr: new TextDecoder("utf-8") };
      const { counter, stopAfter } = invocation;
      /** @type {Job} */
      const job = {
        out: { chunks: [], size: 0 },
        err: { chunks: [], size: 0 },
        take: (data) => {
          const bytes = decode(data.data, data.encoding);
          const sink = data.stream === "stderr" ? job.err : job.out;
          sink.chunks.push(bytes);
          sink.size += bytes.length;
          if (onOutput) {
            const stream = data.stream === "stderr" ? "stderr" : "stdout";
            onOutput(stream, heard[stream].decode(bytes, { stream: true }));
          }
          if (job.out.size + job.err.size > OUTPUT_LIMIT) job.stop("overflow");
          if (data.stream !== "stderr" && stopAfter > 0 && counter) {
            if (counter.feed(decoder.decode(bytes, { stream: true })) >= stopAfter)
              job.stop("stopped");
          }
        },
        stop: (flag) => {
          flags[flag] = true;
          if (stopping) return;
          stopping = true;
          if (killAtOnce) {
            void kill(procId, invocation.command, "kill");
            return;
          }
          void kill(procId, invocation.command, "int");
          timers.push(setTimer(() => void kill(procId, invocation.command, "kill"), GRACE_MS));
        },
        settle: (data) => {
          if (!jobs.delete(procId)) return;
          for (const timer of timers) clearTimer(timer);
          signal?.removeEventListener("abort", abort);
          onBusy(jobs.size);
          resolve(
            outcomeOf(
              {
                code: data.code ?? null,
                signal: data.signal ?? null,
                ...flags,
                ms: now() - started,
              },
              job,
            ),
          );
        },
      };
      const abort = () => job.stop("cancelled");
      jobs.set(procId, job);
      onBusy(jobs.size);
      if (timeoutMs > 0) timers.push(setTimer(() => job.stop("timedOut"), timeoutMs));
      if (signal?.aborted) abort();
      else signal?.addEventListener("abort", abort);
      for (const event of early.get(procId)?.events ?? []) feed(job, event);
      early.delete(procId);
      spawned();
    });
  };

  /** Stop every running client. */
  const cancel = () => {
    for (const job of jobs.values()) job.stop("cancelled");
  };

  return { run, cancel, running: () => jobs.size };
}

const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/** @param {string} data @param {"utf8" | "base64"} encoding */
function decode(data, encoding) {
  if (encoding === "utf8") return new TextEncoder().encode(data);
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** One stream's chunks as one array, decoded once so a character split across two still reads. */
function joined(/** @type {Sink} */ sink) {
  const all = new Uint8Array(sink.size);
  let at = 0;
  for (const chunk of sink.chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

/** @type {WeakMap<object, { stdout: Uint8Array, stderr: Uint8Array }>} */
const BYTES = new WeakMap();

/**
 * An outcome whose `stdout` and `stderr` are decoded when first read. The result reader sends the
 * bytes to its worker instead (outputBytes), so a run's output is never decoded on the frame's
 * thread (#38); the version check reads its few bytes as text.
 * @param {Omit<Outcome, "stdout" | "stderr">} fields
 * @param {Job} job
 * @returns {Outcome}
 */
function outcomeOf(fields, job) {
  const bytes = { stdout: joined(job.out), stderr: joined(job.err) };
  /** @type {{ stdout?: string, stderr?: string }} */
  const texts = {};
  const outcome = { ...fields };
  for (const stream of /** @type {const} */ (["stdout", "stderr"]))
    Object.defineProperty(outcome, stream, {
      enumerable: true,
      get: () => {
        texts[stream] ??= new TextDecoder("utf-8").decode(bytes[stream]);
        return texts[stream];
      },
    });
  BYTES.set(outcome, bytes);
  return /** @type {Outcome} */ (outcome);
}

/** The bytes a runner's outcome was read from; none for an outcome made anywhere else. */
export const outputBytes = (/** @type {object} */ outcome) => BYTES.get(outcome);
