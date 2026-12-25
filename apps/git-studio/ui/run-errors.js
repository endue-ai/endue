// What went wrong with a program the runner started, or could not start: git's own words, or a
// sentence of the app's (`error.<id>` in the catalogs) with the error it was made of.

import { Said } from "./words.js";

/**
 * @typedef {import("./run.js").Outcome} Outcome
 * @typedef {import("./run.js").Program} Program
 */

/** git ended with a failure, a timeout or a cancel; `outcome` holds what it said. */
export class GitError extends Said {
  /**
   * @param {string} message What an agent is answered, and what git itself said.
   * @param {Partial<Outcome> & { cancelled?: boolean }} [outcome]
   * @param {string} [id] The catalog id after `error.`, for what the desk says in its own words.
   * @param {Record<string, string | number>} [params]
   * @param {unknown} [cause] The error it was made of.
   */
  constructor(message, outcome = {}, id = undefined, params = {}, cause = undefined) {
    super(id, message, params, cause);
    this.name = "GitError";
    this.outcome = outcome;
    this.cancelled = outcome.cancelled === true;
  }
}

/** What git said, without its `fatal:` and `error:` prefixes, or a plain line about the exit. */
export function explain(
  /** @type {readonly string[]} */ args,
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
  return `${program} ${commandIn(args)} ${how}.`;
}

/** The command among git's arguments, after the options of git itself (`-c name=value`). */
export function commandIn(/** @type {readonly string[]} */ args) {
  let at = 0;
  while (args[at]?.startsWith("-")) at += args[at] === "-c" ? 2 : 1;
  return args[at] ?? "";
}

/**
 * The catalog id and values for the plain line `explain` falls back to; the command alone when git
 * said something.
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
  const command = `${program} ${commandIn(args)}`;
  if (said) return [undefined, { command }];
  return outcome.signal
    ? ["ended", { command, signal: outcome.signal }]
    : ["exited", { command, code: String(outcome.code) }];
}

/** A program that ended with a failure. */
export const exitError = (
  /** @type {readonly string[]} */ args,
  /** @type {Outcome} */ outcome,
  /** @type {Program} */ program,
) => new GitError(explain(args, outcome, program), outcome, ...exitWords(args, outcome, program));

/** Why a program did not start: it or the folder is not there, or what the desk said. */
export function spawnError(
  /** @type {Program} */ program,
  /** @type {unknown} */ error,
  /** @type {string | undefined} */ cwd,
) {
  if (codeOf(error) !== "not_found")
    return new GitError(`Could not run ${program}.`, {}, "couldNotRun", { program }, error);
  if (program !== "git")
    return new GitError(
      `Could not find ${program}. Install it on Desk's PATH, sign in with ${program} auth login, and refresh.`,
      {},
      "notFound",
      { program },
    );
  // The core says "no such program" for git, and "No such file or directory" for the folder.
  if (cwd && !/no such program/i.test(String(/** @type {Error} */ (error).message)))
    return new GitError(
      `${cwd} is not there. It may have been moved or removed.`,
      {},
      "folderGone",
      { path: cwd },
    );
  return new GitError(
    "git is not installed or not on PATH: install git, then try again.",
    {},
    "noGit",
  );
}

export const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";
