// Several acts in one app asked once (ADR 0885): the steps listed up front, on one card. Each later
// call that is a listed step, in that app and in this request, needs no card of its own; anything
// not listed, another app, or a key press after another app came to the front asks again.

/** @typedef {(method: string, params: Record<string, unknown>, invocation: any) => Promise<any>} Act */
/** @typedef {(wanted: unknown) => Promise<any>} AppOf */

const SHAPE = "A step is { window, act }, { keys } or { text }.";

/** One step as computer.plan takes it: a window and its act, chords, or text; one kind only. */
export function stepOf(/** @type {any} */ raw) {
  const kinds = ["window", "keys", "text"].filter((key) => raw?.[key] !== undefined);
  if (kinds.length !== 1) throw new Error(SHAPE);
  if (kinds[0] === "window") {
    if (!Number.isInteger(raw.window) || typeof raw.act !== "string") throw new Error(SHAPE);
    return { window: raw.window, act: raw.act };
  }
  if (kinds[0] === "keys") {
    const keys = Array.isArray(raw.keys) ? raw.keys.map(String) : [String(raw.keys)];
    return { keys };
  }
  return { text: String(raw.text) };
}

/**
 * @param {Act} act
 * @param {AppOf} app
 */
export function planTools(act, app) {
  return {
    async plan(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      const found = await app(args.app);
      if (!found) throw new Error(`${args.app} is not running.`);
      const steps = (Array.isArray(args.steps) ? args.steps : []).map(stepOf);
      if (steps.length === 0) throw new Error(`List at least one step. ${SHAPE}`);
      const result = await act("computer.plan", { pid: found.pid, steps }, invocation);
      return { summary: result.summary, steps: result.steps };
    },
  };
}
