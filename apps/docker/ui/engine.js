// Who the app talks to and what is wrong with it: the versions `docker version` reports, the
// context in use, and the one problem the header shows until a read works again, with its kind
// (DockerError's), so the controller knows whether waiting can help.

import { DockerError, errorText, exitError, failed } from "./errors.js";
import { VERSION_ARGS } from "./lists.js";
import { parseVersion } from "./parse-engine.js";

/**
 * @typedef {import("./parse-engine.js").Version} Version
 * @typedef {import("@endue-ai/ui").ErrorPanel} ErrorPanel
 * @typedef {{ context: string, engine: string, problem: string, trouble?: ErrorPanel,
 *   live: boolean }} Header `trouble` is the problem as the desk's panel says it.
 */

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
  /** What is wrong, until a read works again; worded when it is read. @type {unknown} */
  let wrong;
  /** The problem's sentence in the desk's language now: "" when nothing is wrong. */
  const words = () => (wrong === undefined ? "" : errorText(wrong));
  const trouble = () => (wrong === undefined ? undefined : failed(wrong));

  const header = () => {
    const server = version.server;
    view.header({
      context: context() || version.client?.context || "",
      // The engine's version alone: Docker Desktop's is on the overview's engine card.
      engine: server ? `Docker ${server.version}` : "",
      problem: words(),
      trouble: trouble(),
      live: live(),
    });
  };

  return {
    header,
    /** What `docker version` said last. */
    version: () => version,
    /** The sentence the header shows, or "". */
    problem: words,
    /** The same, as the desk's panel says it. */
    trouble,
    /** What kind of failure the problem is (missing, denied, daemon …), or "". */
    kind: () => (wrong instanceof DockerError ? (wrong.kind ?? "") : ""),
    /** Whether the engine answered and nothing is wrong. */
    up: () => version.server !== null && wrong === undefined,
    /** Ask the engine who it is; true when it answered. */
    async probe() {
      try {
        const outcome = await runner.run([...VERSION_ARGS], { ok: [1] });
        version = parseVersion(outcome.stdout);
        wrong = version.server ? undefined : exitError([...VERSION_ARGS], outcome);
      } catch (error) {
        version = { client: null, server: null };
        wrong = error;
      }
      header();
      return wrong === undefined;
    },
    /** A run failed: when it says the engine is unreachable (not a missing Compose), say so. */
    failed(/** @type {unknown} */ error) {
      const failure = error instanceof DockerError ? error.kind : undefined;
      if (!failure || failure === "compose" || words() === errorText(error)) return;
      wrong = error;
      header();
    },
    /** A read worked: whatever was wrong is not any more. */
    ok() {
      if (wrong === undefined) return;
      wrong = undefined;
      header();
      back();
    },
  };
}
