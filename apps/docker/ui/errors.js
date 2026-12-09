// What docker said, as a sentence the person reads: the daemon's and the CLI's prefixes taken off,
// usage hints dropped, and the failures everyone meets (no engine at the endpoint, the socket not
// allowed, Compose missing, a context that is gone) said the same way every time, with what to do.

import { t } from "./words.js";

/** @typedef {{ code: number | null, signal: string | null, stdout: string, stderr: string }} Outcome */

/**
 * A failure's text in the desk's language: errors the app itself words carry `fault` (an id of
 * en.json under `error.`) and its `params`, and their English `message` is what an agent reads.
 * What docker said has no fault: it is shown as it came.
 * @param {unknown} error
 */
export function errorText(error) {
  const e = /** @type {any} */ (error);
  if (typeof e?.said === "string") return e.said;
  if (typeof e?.fault !== "string") return String(e?.message ?? e);
  const { what, kind, ...rest } = e.params ?? {};
  return t(`error.${e.fault}`, {
    ...rest,
    ...(what ? { what: t(`error.what.${what}`) } : {}),
    ...(kind ? { kind: t(`error.kind.${kind}`) } : {}),
  });
}

/** The labels callers name a value by, as ids of the `error.what.` messages. */
const WHAT = /** @type {Record<string, string>} */ ({
  "The container": "container",
  "The image": "image",
  "The volume": "volume",
  "The network": "network",
  "The driver": "driver",
  "The service": "service",
  "The container name": "containerName",
  "The path": "path",
  "The destination": "destination",
  "The source": "source",
  "The Dockerfile": "dockerfile",
  "The build context": "buildContext",
});
export const whatOf = (/** @type {string} */ label) => WHAT[label] ?? "";

/** A failure of the app's own: English for the agents, with its id and values for the page. @param {string} message @param {string} fault @param {Record<string, string | number>} [params] */
export const faulty = (message, fault, params) =>
  Object.assign(new Error(message), { fault, params });

/**
 * No engine answers where docker looked, which docker's own words name: "not reachable", as the
 * header says, since Docker Desktop may run while the context's socket is elsewhere.
 * @param {string} [at] The endpoint, e.g. unix:///var/run/docker.sock.
 */
export const notReachable = (at = "") =>
  `Docker is not reachable${at ? ` at ${at}` : ""}: start Docker Desktop, Colima, OrbStack or the docker service, or pick another context, then try again.`;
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
 * The same, as the text in English and, for the failures the app words itself, the id and values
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
      text: `The Docker context ${name} does not exist: pick another with Docker: switch context.`,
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

/** docker ended with a failure, a timeout or a cancel; `outcome` holds what it said. */
export class DockerError extends Error {
  /**
   * @param {string} message
   * @param {Partial<Outcome> & { cancelled?: boolean, kind?: string, fault?: string,
   *   params?: Record<string, string | number> }} [outcome]
   */
  constructor(message, outcome = {}) {
    super(message);
    this.name = "DockerError";
    this.outcome = outcome;
    this.cancelled = outcome.cancelled === true;
    /** The id of the sentence the page words in the desk's language (errors.js errorText), and its values. */
    this.fault = outcome.fault;
    this.params = outcome.params;
    /** What went wrong, for the header: missing, unsupported, denied, daemon, socket, compose. */
    this.kind = outcome.kind ?? kindOf(outcome.stderr ?? "");
  }
}
