// Who the app talks to and what is wrong with it: the versions `docker version` reports, the
// context in use, and the one problem the header shows until a read works again, with its kind
// (DockerError's), so the controller knows whether waiting can help.

import { diagnose, errorText, kindOf } from "./errors.js";
import { VERSION_ARGS } from "./lists.js";
import { parseVersion } from "./parse-engine.js";
import { DockerError } from "./run.js";

/**
 * @typedef {import("./parse-engine.js").Version} Version
 * @typedef {{ context: string, engine: string, problem: string, live: boolean }} Header
 */

/** What went wrong, as the words it is said in: an error of the app's own is worded when read. */
const faultOf = (/** @type {unknown} */ error) => {
  const e = /** @type {any} */ (error);
  return { text: errorText(error), fault: e?.fault, params: e?.params };
};

/**
 * @param {object} deps
 * @param {Pick<ReturnType<typeof import("./run.js").createRunner>, "run">} deps.runner
 * @param {{ header(header: Header): void }} deps.view
 * @param {() => string} deps.context The context picked in the app, or "".
 * @param {() => boolean} deps.live Whether the event stream runs.
 * @param {() => void} [deps.back] A read worked while a problem was shown: the engine is back.
 */
export function createEngine({ runner, view, context, live, back = () => {} }) {
  /** @type {Version} */
  let version = { client: null, server: null };
  /** @type {{ text: string, fault?: string, params?: Record<string, string | number> } | undefined} */
  let wrong;
  /** The problem's sentence in the desk's language now: "" when nothing is wrong. */
  const words = () =>
    wrong
      ? wrong.fault
        ? errorText({ fault: wrong.fault, params: wrong.params })
        : wrong.text
      : "";
  /** What kind of failure the problem is (missing, denied, daemon …), or "". */
  let kind = "";

  const header = () => {
    const server = version.server;
    view.header({
      context: context() || version.client?.context || "",
      // The engine's version alone: Docker Desktop's is on the overview's engine card.
      engine: server ? `Docker ${server.version}` : "",
      problem: words(),
      live: live(),
    });
  };

  return {
    header,
    /** What `docker version` said last. */
    version: () => version,
    /** The sentence the header shows, or "". */
    problem: words,
    /** What kind of failure the problem is, or "". */
    kind: () => kind,
    /** Whether the engine answered and nothing is wrong. */
    up: () => version.server !== null && !wrong,
    /** Ask the engine who it is; true when it answered. */
    async probe() {
      try {
        const outcome = await runner.run([...VERSION_ARGS], { ok: [1] });
        version = parseVersion(outcome.stdout);
        wrong = version.server ? undefined : diagnose([...VERSION_ARGS], outcome);
        kind = version.server ? "" : (kindOf(outcome.stderr) ?? "");
      } catch (error) {
        version = { client: null, server: null };
        wrong = faultOf(error);
        kind = error instanceof DockerError ? (error.kind ?? "") : "";
      }
      header();
      return !wrong;
    },
    /** A run failed: when it says the engine is unreachable (not a missing Compose), say so. */
    failed(/** @type {unknown} */ error) {
      const failure = error instanceof DockerError ? error.kind : undefined;
      if (!failure || failure === "compose" || words() === errorText(error)) return;
      wrong = faultOf(error);
      kind = failure;
      header();
    },
    /** A read worked: whatever was wrong is not any more. */
    ok() {
      if (!wrong) return;
      wrong = undefined;
      kind = "";
      header();
      back();
    },
  };
}
