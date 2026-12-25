// What a dock row knows and does: the quantisation its server lists, Unload through Ollama or the
// app's own eject for a built-in engine (its process belongs to the main page); a model on another
// server has no Unload. A row opens the main window at its model. After an unload the servers are
// asked again, so the row leaves at the next sample.
import { targetsOf } from "../live/sample.js";
import { modelKey, quantOf } from "../models.js";
import { unload as ollamaUnload } from "../ollama.js";

/**
 * @typedef {import("../live/reading.js").ModelReadings} ModelReadings
 * @typedef {import("./row.js").Can} Can
 * @typedef {(name: string, args?: Record<string, unknown>) => Promise<any>} Run
 */

/**
 * @param {import("../app.js").App} app
 * @param {{ run: Run, refresh: () => Promise<unknown> }} o `refresh` looks at the servers again.
 */
export function dockActions(app, { run, refresh }) {
  const { S } = app;
  /** The target a model is read from. @param {ModelReadings} model */
  const targetOf = (model) =>
    targetsOf(S.get()).find((target) => target.models.some((m) => m.key === model.key));
  /** The built-in engine a model runs in. @param {ModelReadings} model */
  const engineOf = (model) => {
    const target = targetOf(model);
    return target ? S.get().engines.find((e) => e.id === target.id) : undefined;
  };

  return {
    /** The quantisation the server lists for a model, or the one its name says. @param {ModelReadings} model */
    quant: (model) =>
      S.get().models.find((m) => modelKey(m) === model.key)?.quant ??
      quantOf(model.name) ??
      quantOf(model.key),
    /** @param {ModelReadings} model @returns {Can} */
    can(model) {
      if (engineOf(model)) return { unload: "eject" };
      return { unload: targetOf(model)?.kind === "ollama" ? "yes" : "no" };
    },
    /** @param {ModelReadings} model */
    async unload(model) {
      const engine = engineOf(model);
      if (engine) {
        await run("endue.local-models.eject", { model: engine.alias });
      } else {
        const target = targetOf(model);
        const id = target?.models.find((m) => m.key === model.key)?.id;
        if (target?.kind !== "ollama" || !id) return;
        await ollamaUnload(app.sockets, target, id);
      }
      await refresh();
    },
    /** @param {ModelReadings} model */
    open: (model) => run("endue.local-models.open", { model: model.key }).catch(() => {}),
  };
}
