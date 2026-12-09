// Git Studio's runner, the same contract as endue.git's (apps have no shared code, so it is kept
// here in full). Runs a scoped program through the bridge: `proc.spawn` without a shell, output gathered from
// `proc.output` events by process id until `proc.exit`, a timeout and a cancel that kill, and one
// ask with `perm.request` when the grant is missing. Every failure is an Error whose message is the
// sentence the person reads. Output that arrives before the spawn answer names its process is kept.

import { foreignPrograms, LIST_SETTINGS, parseSettings, standIns } from "./own-settings.js";
import { Said, t } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppBridge} AppBridge
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {{ code: number | null, signal: string | null, stdout: string, stderr: string }} Outcome
 * @typedef {"git" | "gh" | "glab"} Program
 * @typedef {{ cwd?: string, timeoutMs?: number, ok?: number[], input?: string, program?: Program }} RunOptions
 *   `input` is written to stdin, which then closes (`proc.write` with `close`).
 * @typedef {{ chunks: Uint8Array[], size: number }} Sink
 * @typedef {{ program: Program, out: Sink, err: Sink, timer: ReturnType<typeof setTimeout> | undefined, settle(outcome: Outcome): void, fail(error: Error, signal?: "term" | "kill"): void }} Job
 */

/** The default program scope, with no PTY. */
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
    throw new Error(`${JSON.stringify(value)} is not a ${what} git can take.`);
  return value;
}

const CLI_ENV = Object.freeze({
  gh: { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_DEBUG: "" },
  glab: {
    GLAB_NO_PROMPT: "1",
    GLAB_CHECK_UPDATE: "0",
    GLAB_DEBUG: "false",
    GLAB_DEBUG_HTTP: "false",
  },
});

// A Finder-launched app may miss Homebrew. Try common Unix install folders after PATH fails.
const CLI_PATH_FALLBACK =
  "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/snap/bin:/home/linuxbrew/.linuxbrew/bin";

export const DEFAULT_TIMEOUT_MS = 30_000;
const OUTPUT_LIMIT = 8 * 1024 * 1024;
/** What is kept of processes whose spawn has not answered: this many of them, this much of each. */
const EARLY_PROCS = 32;
const EARLY_EVENTS = 512;

/** git ended with a failure, a timeout or a cancel; `outcome` holds what it said. */
export class GitError extends Said {
  /**
   * @param {string} message What an agent is answered, and what git itself said.
   * @param {Partial<Outcome> & { cancelled?: boolean }} [outcome]
   * @param {string} [id] The catalog id after `error.`, for what the desk says in its own words.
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
  /** @type {Map<Program, Promise<{ granted: boolean }>>} */
  const grants = new Map();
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
          new GitError(
            `${job.program} wrote more than 8 MiB. Try again with a smaller result.`,
            {},
            "tooLarge",
            { program: job.program },
          ),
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
   * Start the program once. Share the permission request across concurrent reads.
   * @param {string[]} args
   * @param {string | undefined} cwd
   * @param {Program} program
   */
  const spawn = async (args, cwd, program) => {
    const params = {
      command: program,
      args: program === "git" ? [...GIT_FLAGS, ...args] : args,
      ...(cwd ? { cwd } : {}),
      env: program === "git" ? { ...GIT_ENV } : { ...CLI_ENV[program], NO_COLOR: "1" },
      scope: scopeOf(program),
    };
    const start = async () => {
      try {
        return await bridge.call("proc.spawn", params);
      } catch (error) {
        if (
          program === "git" ||
          codeOf(error) !== "not_found" ||
          globalThis.navigator?.platform?.startsWith("Win")
        )
          throw error;
        return bridge.call("proc.spawn", {
          ...params,
          env: { ...params.env, PATH: CLI_PATH_FALLBACK },
        });
      }
    };
    try {
      return await start();
    } catch (error) {
      const code = codeOf(error);
      if (code === "unsupported")
        throw new GitError(
          "This desk cannot run programs yet: proc.spawn is unsupported.",
          {},
          "unsupported",
        );
      if (code !== "permission_denied") throw spawnError(program, code);
    }
    let request = grants.get(program);
    if (!request) {
      const reason =
        program === "git"
          ? (options.reason?.(cwd) ?? (cwd ? t("perm.reasonIn", { cwd }) : t("perm.reason")))
          : t("perm.origin", { program });
      request = bridge
        .call("perm.request", { permission: params.scope, reason })
        .catch(() => ({ granted: false }))
        .finally(() => grants.delete(program));
      grants.set(program, request);
    }
    if (!(await request).granted)
      throw new GitError(`Not allowed to run ${program}.`, {}, "notAllowed", { program });
    try {
      return await start();
    } catch (error) {
      throw spawnError(program, codeOf(error));
    }
  };

  const kill = (
    /** @type {string} */ procId,
    /** @type {"term" | "kill"} */ signal,
    /** @type {Program} */ program,
  ) => bridge.call("proc.kill", { procId, signal, scope: scopeOf(program) }).catch(() => {});

  /**
   * Run the program with `args` and resolve with what it wrote. A non-zero exit rejects with a
   * `GitError` unless `ok` lists the code. `timeoutMs: 0` waits as long as it takes.
   * @param {string[]} args
   * @param {RunOptions} [options]
   * @returns {Promise<Outcome>}
   */
  const run = async (args, options = {}) => {
    const program = options.program ?? "git";
    // Only git reads a folder's own settings; the provider CLIs take theirs from the person.
    const flags = program === "git" ? [...(await guard(options.cwd)), ...args] : args;
    return runAs(flags, args, options, program);
  };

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
   * @param {Program} [program]
   * @returns {Promise<Outcome>}
   */
  const runAs = async (flags, args, options, program = "git") => {
    spawning += 1;
    const { procId } = await spawn([...flags], options.cwd, program).catch((error) => {
      answered();
      throw error;
    });
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const outcome = await new Promise((resolve, reject) => {
      /** @type {Job} */
      const job = {
        program,
        out: { chunks: [], size: 0 },
        err: { chunks: [], size: 0 },
        timer: undefined,
        settle: (outcome) => {
          finish();
          resolve(outcome);
        },
        fail: (error, signal = "kill") => {
          finish();
          void kill(procId, signal, program);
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
          const command = `${program} ${args[0] ?? ""}`;
          job.fail(
            new GitError(`${command} took longer than ${seconds} s.`, {}, "timeout", {
              command,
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
        const scope = scopeOf(program);
        bridge
          .call("proc.write", { procId, data: options.input, close: true, scope })
          .catch((error) =>
            job.fail(
              new GitError(
                `Could not hand ${program} its input: ${codeOf(error)}.`,
                {},
                "handInput",
                { program, code: codeOf(error) },
              ),
            ),
          );
      }
    });
    if (outcome.code === 0 || (options.ok ?? []).includes(outcome.code ?? -1)) return outcome;
    throw new GitError(
      explain([...args], outcome, program),
      outcome,
      ...exitWords(args, outcome, program),
    );
  };

  /** Stop every running process (a fetch or push that takes too long). */
  const cancel = () => {
    for (const job of jobs.values())
      job.fail(new GitError("Cancelled.", { cancelled: true }, "cancelled"), "term");
  };

  return { run, cancel, running: () => jobs.size };
}

/** What git said, without its `fatal:` and `error:` prefixes, or a plain line about the exit. */
export function explain(
  /** @type {string[]} */ args,
  /** @type {Outcome} */ outcome,
  /** @type {Program} */ program = "git",
) {
  const conflict = outcome.stdout.split("\n").find((line) => line.startsWith("CONFLICT "));
  if (conflict) return conflict;
  const said = outcome.stderr
    .split("\n")
    .map((line) => line.replace(/^(fatal|error|warning): /, "").trim())
    .filter((line) => line !== "" && !line.startsWith("hint:"));
  if (said.length > 0) return said.slice(0, 3).join(" ");
  const how = outcome.signal ? `was ended by ${outcome.signal}` : `exited with ${outcome.code}`;
  return `${program} ${args[0] ?? ""} ${how}.`;
}

/**
 * The catalog id and values for the plain line `explain` falls back to; none when git said something.
 * @returns {[string | undefined, Record<string, string | number>]}
 */
function exitWords(
  /** @type {readonly string[]} */ args,
  /** @type {Outcome} */ outcome,
  /** @type {Program} */ program,
) {
  const said =
    outcome.stdout.split("\n").some((line) => line.startsWith("CONFLICT ")) ||
    outcome.stderr
      .split("\n")
      .some(
        (line) =>
          line.replace(/^(fatal|error|warning): /, "").trim() !== "" && !line.startsWith("hint:"),
      );
  if (said) return [undefined, {}];
  const command = `${program} ${args[0] ?? ""}`;
  return outcome.signal
    ? ["ended", { command, signal: outcome.signal }]
    : ["exited", { command, code: String(outcome.code) }];
}

const scopeOf = (/** @type {Program} */ program) => ({ ...GIT_SCOPE, commands: [program] });

function spawnError(/** @type {Program} */ program, /** @type {string} */ code) {
  const notFound = program !== "git" && code === "not_found";
  return new GitError(
    notFound
      ? `Could not find ${program}. Install it on Desk's PATH, sign in with ${program} auth login, and refresh.`
      : `Could not run ${program}: ${code}.`,
    {},
    notFound ? "notFound" : "couldNotRun",
    notFound ? { program } : { program, code },
  );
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
