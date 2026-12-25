// How the app's commands and the view's actions meet a failure: the status line says why
// and a cancel stays quiet. A command's failure still ends its request (the palette or the agent
// hears it); an action's never reaches the DOM. Each command id is answered once. No DOM.

import { caught } from "@endue-ai/ui";
import { t } from "./strings/index.js";

/**
 * @typedef {{ say(said: import("@endue-ai/ui").Status): void }} Said
 * @typedef {import("@endue-ai/app-sdk").Invocation} Invocation
 * @typedef {(name: string, handler: (args: any, invocation?: Invocation) => unknown) => void} Answer
 */

/** The bridge or command code an error carries, if any. */
export const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code;

/** The app's own errors: each is a sentence, which may quote a server or a program. */
const OWN = new Set(["Error", "RunError"]);
/** What the app does not run or send, and says why. */
const REFUSALS = new Set(["Refusal", "AgentRefusal"]);

/**
 * A failure as the status line shows it: a sentence of the app's stays as it is, and what the desk or
 * the page's own code threw says why by its kind.
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export const failed = (/** @type {unknown} */ error) => {
  if (!(error instanceof Error) || codeOf(error) || error.cause !== undefined) return caught(error);
  if (REFUSALS.has(error.name)) return { text: error.message, tone: "warning" };
  return OWN.has(error.name) ? { text: error.message } : caught(error);
};

/**
 * The app's way of answering a command: the handler gets its arguments (`{}` when none) and a
 * failure is said before it ends the request.
 * @param {{ on(name: string, handler: (args: unknown, invocation?: Invocation) => unknown): void }} commands
 * @param {Said} view
 * @returns {Answer}
 */
export function answerer(commands, view) {
  /** @type {Set<string>} */
  const answered = new Set();
  return (name, handler) => {
    if (answered.has(name)) throw new Error(t("answer.isAnsweredTwice", { name: String(name) }));
    answered.add(name);
    commands.on(name, async (args, invocation) => {
      try {
        return await handler(args ?? {}, invocation);
      } catch (error) {
        if (codeOf(error) !== "cancelled") view.say(failed(error));
        throw error;
      }
    });
  };
}

/**
 * The guard of the view's buttons and keys: a failure is said, never thrown at the DOM.
 * @param {Said} view
 */
export const guarded =
  (view) =>
  (/** @type {(...args: any[]) => unknown} */ fn) =>
  async (/** @type {unknown[]} */ ...args) => {
    try {
      const done = await fn(...args);
      return done;
    } catch (error) {
      if (codeOf(error) !== "cancelled") view.say(failed(error));
      return undefined;
    }
  };
