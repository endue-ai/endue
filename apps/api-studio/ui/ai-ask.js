// AI through the desk's brain (brain.ask, under brain:ask): each question goes with a tool whose
// arguments are the answer, so nothing is read out of prose. The answer arrives as brain.turn
// events for this app only; a turn that answers before its id came back is kept until it does.

import { worded } from "@endue-ai/ui";
import { panelOf } from "./result-words.js";
import { language, t } from "./words.js";

export const SCOPE = Object.freeze({ permission: "brain:ask" });
const PROMPT_MAX = 30_000;
const WAIT_MS = 120_000;

/** An error worded again wherever it is shown, and why when another one was behind it. @param {string} id @param {unknown} [cause] */
const problem = (id, cause = undefined) =>
  Object.assign(new Error(worded(t(id), cause, language()).message, { cause }), { said: { id } });

/** The panel an ask's error is, in the page's language when it is drawn. @param {any} error @returns {() => import("@endue-ai/ui").ErrorPanel} */
export const sayError = (error) => () =>
  panelOf({ error: String(error?.message ?? error), said: error?.said, cause: error?.cause });

/** Cut `text` to `max` characters, saying so at the cut. */
export function clip(/** @type {string} */ text, max = 12_000) {
  return text.length <= max
    ? text
    : `${text.slice(0, max)}\n… (${text.length - max} more characters cut)`;
}

/**
 * @typedef {{ name: string, description: string, schema: Record<string, unknown> }} Tool
 * @param {{ call(method: string, params: any): Promise<any>, onEvent(fn: (e: any) => void): unknown }} bridge
 */
export function createAsker(bridge) {
  /** @type {Map<string, { resolve(v: any): void, reject(e: Error): void, timer: ReturnType<typeof setTimeout> }>} */
  const waiting = new Map();
  /** @type {Map<string, any>} */
  const early = new Map();

  const settle = (/** @type {any} */ data) => {
    const turn = waiting.get(data.turnId);
    if (!turn) return false;
    if (data.kind === "completed") turn.resolve(data.structured ?? null);
    else if (data.kind === "error" || data.kind === "offline")
      turn.reject(
        data.text
          ? new Error(data.text)
          : problem(data.kind === "offline" ? "ai.offline" : "ai.failed"),
      );
    else return true;
    clearTimeout(turn.timer);
    waiting.delete(data.turnId);
    return true;
  };

  bridge.onEvent((event) => {
    if (event.event !== "brain.turn") return;
    const data = event.data;
    if (!settle(data) && ["completed", "error", "offline"].includes(data.kind))
      early.set(data.turnId, data);
  });

  /**
   * Ask once; resolves with the tool's arguments, or null when the brain answered in words only.
   * @param {string} prompt @param {Tool} tool @returns {Promise<any>}
   */
  async function ask(prompt, tool) {
    let turnId;
    try {
      ({ turnId } = await bridge.call("brain.ask", {
        prompt: prompt.slice(0, PROMPT_MAX),
        tool,
        scope: { ...SCOPE },
      }));
    } catch (error) {
      if (/** @type {any} */ (error)?.code === "unsupported") throw problem("ai.noBrain");
      throw problem("ai.askFailed", error);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(turnId);
        reject(problem("ai.tooLong"));
      }, WAIT_MS);
      waiting.set(turnId, { resolve, reject, timer });
      const kept = early.get(turnId);
      if (kept) {
        early.delete(turnId);
        settle(kept);
      }
    });
  }
  return { ask };
}

/** @typedef {ReturnType<typeof createAsker>} Asker */
