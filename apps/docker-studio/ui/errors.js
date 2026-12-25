// What docker said, as a sentence the person reads (endue.docker's words, so both apps say a
// failure the same way): the daemon's and the CLI's prefixes taken off, usage hints dropped, and the
// failures everyone meets (no engine at the endpoint, the socket not allowed, Compose missing, a
// context that is gone) said the same way every time, with what to do.

import { caught, errorPanel, worded } from "@endue-ai/ui";
import { language, t } from "./words.js";

/** @typedef {{ code: number | null, signal: string | null, stdout: string, stderr: string }} Outcome */

/**
 * A failure's text in the desk's language: errors the studio itself words carry `fault` (an id of
 * en.json under `error.`) and its `params`, and their English `message` is what an agent reads. The
 * `cause` an error was made of says why after it. What docker said has no fault: it is shown as it came.
 * @param {unknown} error
 */
export function errorText(error) {
  const e = /** @type {any} */ (error);
  if (typeof e?.fault !== "string") return String(e?.message ?? e);
  return worded(t(`error.${e.fault}`, e.params), e.cause, language()).message;
}

/**
 * A failure as the desk's panel shows it: the studio's own sentence says it all; what docker said
 * stays behind Details, under `title` or a general one.
 * @param {unknown} error @param {string} [title]
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function failed(error, title) {
  const e = /** @type {any} */ (error);
  if (typeof e?.fault !== "string") return { ...(title ? { title } : {}), error };
  return e.cause === undefined
    ? { text: errorText(error) }
    : caught(e.cause, t(`error.${e.fault}`, e.params));
}

/** The same in the place of the list or the preview that was not read, with Try again where `retry` reads it. @param {unknown} error @param {string} title @param {() => void} [retry] */
export const failedPart = (error, title, retry) =>
  errorPanel(document, { ...failed(error, title), look: "compact", ...(retry ? { retry } : {}) });

/** A failure of the studio's own: English for the agents, with its id and values for the page, and the error it was made of. @param {string} message @param {string} fault @param {Record<string, string | number>} [params] @param {unknown} [cause] */
export const faulty = (message, fault, params = undefined, cause = undefined) =>
  Object.assign(new Error(worded(message, cause, "en").message, { cause }), { fault, params });

/**
 * No engine answers where docker looked, which docker's own words name: "not reachable", since an
 * engine may run while the context's socket is elsewhere.
 * @param {string} [at] The endpoint, e.g. unix:///var/run/docker.sock.
 */
export const notReachable = (at = "") =>
  `Docker is not reachable: ${at ? `nothing answers at ${at}. Start` : "start"} the Docker engine, or pick another context, then try again.`;
export const NOT_REACHABLE = notReachable();
export const SOCKET_DENIED =
  "Not allowed to reach the Docker socket: add your user to the docker group, or pick a rootless context.";
export const NO_COMPOSE =
  "Docker Compose v2 is not installed: the compose commands need the docker compose app.";

const PATTERNS = /** @type {const} */ ([
  [
    "daemon",
    /cannot connect to the docker daemon|failed to connect to the docker api|error during connect|is the docker daemon running/i,
  ],
  ["socket", /permission denied while trying to connect to the docker (daemon socket|api)/i],
  [
    "compose",
    /'compose' is not a docker command|unknown command:? "?(docker )?compose|unknown flag: --ansi/i,
  ],
  ["context", /context "[^"]*": context not found|context not found/i],
]);

/** Which of the well-known failures stderr shows, if any. */
export function kindOf(/** @type {string} */ stderr) {
  for (const [kind, pattern] of PATTERNS) if (pattern.test(stderr)) return kind;
  return undefined;
}

/** The context a "context not found" message names. */
const contextIn = (/** @type {string} */ stderr) => /context "([^"]*)"/.exec(stderr)?.[1] ?? "";

/** Where docker looked for the engine: "… daemon at unix:///….sock. Is …", "… API at …; check …". */
const endpointIn = (/** @type {string} */ stderr) =>
  /(?:daemon|api) at (\S+?)[.;]?(?:\s|$)/i.exec(stderr)?.[1] ?? "";

/**
 * What docker said, without its prefixes and hints, three lines at most; or a plain line about the
 * exit when it said nothing.
 * @param {string[]} args
 * @param {Outcome} outcome
 */
export function explain(args, outcome) {
  return diagnose(args, outcome).text;
}

/**
 * The same, as the text in English and, for the failures the studio words itself, the id and values
 * the page words in the desk's language.
 * @param {string[]} args
 * @param {Outcome} outcome
 * @returns {{ text: string, fault?: string, params?: Record<string, string | number> }}
 */
export function diagnose(args, outcome) {
  const kind = kindOf(outcome.stderr);
  if (kind === "daemon") {
    const at = endpointIn(outcome.stderr);
    return {
      text: notReachable(at),
      fault: at ? "notReachableAt" : "notReachable",
      params: { at },
    };
  }
  if (kind === "socket") return { text: SOCKET_DENIED, fault: "socketDenied" };
  if (kind === "compose") return { text: NO_COMPOSE, fault: "noCompose" };
  if (kind === "context") {
    const name = contextIn(outcome.stderr);
    return {
      text: `The Docker context ${name} does not exist: pick another one under Contexts.`,
      fault: "contextGone",
      params: { name },
    };
  }
  const said = outcome.stderr
    .split("\n")
    .map(clean)
    .filter((line) => line !== "" && !HINT.test(line));
  if (said.length > 0) return { text: sentence(said.slice(0, 3).join(" ")) };
  const what = args.find((arg) => !arg.startsWith("-")) ?? "";
  if (outcome.signal)
    return {
      text: `docker ${what} was ended by ${outcome.signal}.`,
      fault: "ended",
      params: { what, signal: outcome.signal },
    };
  return {
    text: `docker ${what} exited with ${outcome.code}.`,
    fault: "exited",
    params: { what, code: String(outcome.code) },
  };
}

/** Lines that are advice about the CLI, not about what failed. */
const HINT = /^(see '|run '|usage:|for more help|to get more help)/i;

/** One line without the daemon's and the CLI's prefixes. */
function clean(/** @type {string} */ line) {
  let text = stripAnsi(line).trim();
  for (;;) {
    const next = text.replace(/^(error response from daemon|error|fatal|warning|docker):\s*/i, "");
    if (next === text) return text;
    text = next;
  }
}

/** The first letter up and a full stop at the end, as the status line reads. */
function sentence(/** @type {string} */ text) {
  const up = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(up) ? up : `${up}.`;
}

// Built from char codes: control characters written into a regular expression read as noise.
const char = (/** @type {number} */ code) => String.fromCharCode(code);
const ESC = char(27);
const BEL = char(7);
/** CSI sequences (colours, cursor moves), OSC sequences (titles, links) and two-byte escapes. */
const ANSI = new RegExp(
  `${ESC}\\[[0-?]*[ -/]*[@-~]|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|${ESC}[@-_]`,
  "g",
);
/** Control characters other than tab and newline. */
const CONTROL = new RegExp(`[${char(0)}-${char(8)}${char(11)}-${char(31)}${char(127)}]`, "g");

/** Text without ANSI escape sequences and other control characters. */
export function stripAnsi(/** @type {string} */ text) {
  return text.replace(ANSI, "").replace(CONTROL, "");
}
