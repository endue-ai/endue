// Runs the git program through the bridge: `proc.spawn` without a shell, output gathered from
// `proc.output` events by process id until `proc.exit`, a timeout and a cancel that kill, and one
// ask with `perm.request` when the grant is missing. Every failure is a Said: an English message, and an
// id and values that word it for the person (words.js). Output that arrives before the spawn answer names its process is kept.

import { foreignPrograms, LIST_SETTINGS, parseSettings, standIns } from "./own-settings.js";
import { Said } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppBridge} AppBridge
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {{ code: number | null, signal: string | null, stdout: string, stderr: string }} Outcome
 * @typedef {{ cwd?: string, timeoutMs?: number, ok?: number[], input?: string }} RunOptions
 *   `input` is written to git's stdin, which then closes (`proc.write` with `close`), for `apply -`.
 * @typedef {{ chunks: Uint8Array[], size: number }} Sink
 * @typedef {{ out: Sink, err: Sink, timer: ReturnType<typeof setTimeout> | undefined, settle(outcome: Outcome): void, fail(error: Error, signal?: "term" | "kill"): void }} Job
 */

/** The scope every call carries: the git program, no PTY. */
export const GIT_SCOPE = Object.freeze({ permission: "proc:spawn", commands: ["git"] });

/** No prompts (a missing credential fails at once), no optional locks, English messages. */
export const GIT_ENV = Object.freeze({
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  LC_ALL: "C",
});

/**
 * Put before every command: no pager, no colour codes, UTF-8 paths as they are; and none of what a
 * folder's own git settings could start while git only reads it: no file-system monitor, no bare
 * repository found inside a working tree, no `ext::` transport.
 */
export const GIT_FLAGS = Object.freeze([
  "--no-pager",
  "-c",
  "color.ui=never",
  "-c",
  "core.quotepath=false",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "safe.bareRepository=explicit",
  "-c",
  "protocol.ext.allow=never",
]);

/**
 * `value` as git's word, never an option: a ref, a remote or a start point that begins with "-"
 * would be read as one.
 * @param {string} value
 * @param {string} what
 */
export function word(value, what) {
  if (typeof value !== "string" || value === "" || value.startsWith("-"))
    throw new Said(`notWord.${what}`, `${JSON.stringify(value)} is not a ${what} git can take.`, {
      value: JSON.stringify(value),
    });
  return value;
}

export const DEFAULT_TIMEOUT_MS = 30_000;
const OUTPUT_LIMIT = 8 * 1024 * 1024;
/** What is kept of processes whose spawn has not answered: this many of them, this much of each. */
const EARLY_PROCS = 32;
const EARLY_EVENTS = 512;

/** git ended with a failure, a timeout or a cancel; `outcome` holds what it said. */
export class GitError extends Said {
  /**
   * @param {string} message English; `id` and `params` word it for the person, as Said does.
   * @param {Partial<Outcome> & { cancelled?: boolean }} [outcome]
   * @param {string} [id]
   * @param {Record<string, string | number>} [params]
   */
  constructor(message, outcome = {}, id = undefined, params = {}) {
    super(id, message, params);
    this.name = "GitError";
    this.outcome = outcome;
    this.cancelled = outcome.cancelled === true;
  }
}

/**
 * @typedef {import("./own-settings.js").Setting} Setting
 * @typedef {{ onBusy?(running: number): void, reason?(cwd: string | undefined): string,
 *   trust?(cwd: string, programs: Setting[]): Promise<boolean> }} RunnerOptions
 *   `trust` asks the person whether a folder's own settings that start a program may (own-settings.js);
 *   without it, or on no, they are replaced by stand-ins.
 */

/** How long what a folder's settings hold is taken as read, in milliseconds. */
const SETTINGS_FRESH_MS = 30_000;

/**
 * @param {Pick<AppBridge, "call" | "onEvent">} bridge
 * @param {RunnerOptions} [options]
 */
export function createRunner(bridge, options = {}) {
  const onBusy = options.onBusy ?? (() => {});
  const reason = options.reason ?? ((cwd) => (cwd ? `To run git in ${cwd}` : "To run git"));
  /** @type {Map<string, Job>} */
  const jobs = new Map();
  /** Events for processes whose spawn answer has not arrived yet. @type {Map<string, BridgeEvent[]>} */
  const early = new Map();
  /** Spawns that have not answered yet: the early events are theirs, and go with the last. */
  let spawning = 0;
  const answered = () => {
    spawning -= 1;
    if (spawning === 0) early.clear();
  };

  const feed = (/** @type {Job} */ job, /** @type {BridgeEvent} */ event) => {
    if (event.event === "proc.output") {
      const sink = event.data.stream === "stderr" ? job.err : job.out;
      const bytes = decode(event.data.data, event.data.encoding);
      sink.chunks.push(bytes);
      sink.size += bytes.length;
      if (job.out.size + job.err.size > OUTPUT_LIMIT) {
        job.fail(
          new GitError("git wrote more than 8 MiB; the output was dropped.", {}, "tooMuchOutput"),
        );
      }
    } else if (event.event === "proc.exit") {
      job.settle({
        code: event.data.code ?? null,
        signal: event.data.signal ?? null,
        stdout: text(job.out),
        stderr: text(job.err),
      });
    }
  };

  bridge.onEvent((event) => {
    if (event.event !== "proc.output" && event.event !== "proc.exit") return;
    const job = jobs.get(event.data.procId);
    if (job) {
      feed(job, event);
      return;
    }
    // With no spawn to answer it is a process of the page before this one, which nobody reads here.
    if (spawning === 0) return;
    const kept = early.get(event.data.procId) ?? [];
    if (kept.length < EARLY_EVENTS || event.event === "proc.exit") kept.push(event);
    early.set(event.data.procId, kept);
    const oldest = early.keys().next().value;
    if (early.size > EARLY_PROCS && oldest !== undefined) early.delete(oldest);
  });

  /**
   * Start git once; when the grant is missing, ask once and try again.
   * @param {string[]} args
   * @param {string | undefined} cwd
   */
  const spawn = async (args, cwd) => {
    const params = {
      command: "git",
      args: [...GIT_FLAGS, ...args],
      ...(cwd ? { cwd } : {}),
      env: { ...GIT_ENV },
      scope: { ...GIT_SCOPE, commands: [...GIT_SCOPE.commands] },
    };
    try {
      return await bridge.call("proc.spawn", params);
    } catch (error) {
      const code = codeOf(error);
      if (code === "unsupported")
        throw new GitError(
          "This desk cannot run programs yet: proc.spawn is unsupported.",
          {},
          "noPrograms",
        );
      if (code !== "permission_denied")
        throw new GitError(`Could not run git: ${code}.`, {}, "couldNotRun", { code });
    }
    const decision = await bridge
      .call("perm.request", { permission: params.scope, reason: reason(cwd) })
      .catch(() => ({ granted: false }));
    if (!decision.granted) throw new GitError("Not allowed to run git.", {}, "notAllowed");
    try {
      return await bridge.call("proc.spawn", params);
    } catch (error) {
      throw new GitError(`Could not run git: ${codeOf(error)}.`, {}, "couldNotRun", {
        code: codeOf(error),
      });
    }
  };

  const kill = (/** @type {string} */ procId, /** @type {"term" | "kill"} */ signal) =>
    bridge
      .call("proc.kill", { procId, signal, scope: { ...GIT_SCOPE, commands: ["git"] } })
      .catch(() => {});

  /**
   * Run git with `args` and resolve with what it wrote. A non-zero exit rejects with a `GitError`
   * whose message is git's own, unless `ok` lists the code. `timeoutMs: 0` waits as long as it takes.
   * @param {string[]} args
   * @param {RunOptions} [options]
   * @returns {Promise<Outcome>}
   */
  const run = async (args, options = {}) =>
    runAs([...(await guard(options.cwd)), ...args], args, options);

  /** Per folder: when its settings were read, and the flags that keep its own programs out. */
  /** @type {Map<string, { at: number, flags: Promise<string[]> }>} */
  const folders = new Map();
  /** The person's answer per folder and the settings they saw: asked once. @type {Map<string, boolean>} */
  const answers = new Map();

  /** The stand-in flags for `cwd`, read again once they are old; none when trusted. */
  const guard = (/** @type {string | undefined} */ cwd) => {
    const key = cwd ?? "";
    const known = folders.get(key);
    if (known && Date.now() - known.at < SETTINGS_FRESH_MS) return known.flags;
    const flags = runAs(LIST_SETTINGS, LIST_SETTINGS, { ...(cwd ? { cwd } : {}), ok: [1, 128] })
      .then(async ({ stdout }) => {
        const settings = parseSettings(stdout);
        const programs = foreignPrograms(settings);
        if (programs.length === 0) return [];
        const seen = `${key}\0${programs.map((s) => `${s.key}=${s.value}`).join("\0")}`;
        if (!answers.has(seen)) {
          const asked = options.trust ? options.trust(key, programs) : false;
          answers.set(seen, await Promise.resolve(asked).catch(() => false));
        }
        return answers.get(seen) ? [] : standIns(programs, settings);
      })
      .catch((/** @type {unknown} */ error) => {
        // Git did not read the settings (no grant, a timeout): nothing runs there until it does.
        folders.delete(key);
        throw error;
      });
    folders.set(key, { at: Date.now(), flags });
    return flags;
  };

  /**
   * Run git with `flags` and the command, `args` naming it in a failure.
   * @param {readonly string[]} flags @param {readonly string[]} args @param {RunOptions} options
   * @returns {Promise<Outcome>}
   */
  const runAs = async (flags, args, options) => {
    spawning += 1;
    const { procId } = await spawn([...flags], options.cwd).catch((error) => {
      answered();
      throw error;
    });
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const outcome = await new Promise((resolve, reject) => {
      /** @type {Job} */
      const job = {
        out: { chunks: [], size: 0 },
        err: { chunks: [], size: 0 },
        timer: undefined,
        settle: (outcome) => {
          finish();
          resolve(outcome);
        },
        fail: (error, signal = "kill") => {
          finish();
          void kill(procId, signal);
          reject(error);
        },
      };
      const finish = () => {
        if (!jobs.delete(procId)) return;
        if (job.timer !== undefined) clearTimeout(job.timer);
        onBusy(jobs.size);
      };
      jobs.set(procId, job);
      onBusy(jobs.size);
      if (timeoutMs > 0) {
        job.timer = setTimeout(() => {
          const seconds = timeoutMs / 1000;
          job.fail(
            new GitError(`git ${args[0] ?? ""} took longer than ${seconds} s.`, {}, "tookLong", {
              command: args[0] ?? "",
              seconds,
            }),
            "term",
          );
        }, timeoutMs);
      }
      for (const event of early.get(procId) ?? []) feed(job, event);
      early.delete(procId);
      answered();
      if (options.input !== undefined) {
        const scope = { ...GIT_SCOPE, commands: [...GIT_SCOPE.commands] };
        bridge
          .call("proc.write", { procId, data: options.input, close: true, scope })
          .catch((error) =>
            job.fail(
              new GitError(`Could not hand git its input: ${codeOf(error)}.`, {}, "noInput", {
                code: codeOf(error),
              }),
            ),
          );
      }
    });
    if (outcome.code === 0 || (options.ok ?? []).includes(outcome.code ?? -1)) return outcome;
    const { message, id, params } = explanation([...args], outcome);
    throw new GitError(message, outcome, id, params);
  };

  /** Stop every running process (a fetch or push that takes too long). */
  const cancel = () => {
    for (const job of jobs.values())
      job.fail(new GitError("Cancelled.", { cancelled: true }, "cancelled"), "term");
  };

  return { run, cancel, running: () => jobs.size };
}

/**
 * What git said, without its `fatal:` and `error:` prefixes, or a plain line about the exit (which
 * has an `id` and its values to word it in the person's language; what git said has none).
 * @param {string[]} args
 * @param {Outcome} outcome
 * @returns {{ message: string, id?: string, params?: Record<string, string | number> }}
 */
function explanation(args, outcome) {
  const said = outcome.stderr
    .split("\n")
    .map((line) => line.replace(/^(fatal|error|warning): /, "").trim())
    .filter((line) => line !== "" && !line.startsWith("hint:"));
  if (said.length > 0) return { message: said.slice(0, 3).join(" ") };
  const command = args[0] ?? "";
  if (outcome.signal)
    return {
      message: `git ${command} was ended by ${outcome.signal}.`,
      id: "ended",
      params: { command, signal: outcome.signal },
    };
  return {
    message: `git ${command} exited with ${outcome.code}.`,
    id: "exited",
    params: { command, code: outcome.code ?? "" },
  };
}

export const explain = (/** @type {string[]} */ args, /** @type {Outcome} */ outcome) =>
  explanation(args, outcome).message;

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

/** Decode once, at the end, so a character split across two chunks still reads right. */
function text(/** @type {Sink} */ sink) {
  const all = new Uint8Array(sink.size);
  let at = 0;
  for (const chunk of sink.chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return new TextDecoder("utf-8").decode(all);
}
