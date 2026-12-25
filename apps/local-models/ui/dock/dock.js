// The dock: a small window above the others with a row for each model loaded on this computer, drawn
// from each sample of the readings (surface "dock"), and Unload. With no model loaded it says so,
// and takes no sample and no frame. Unload asks first when the model is answering, and says so over
// the rows when the model stays.
import { caught, confirmDialog, errorPanel } from "@endue-ai/ui";
import { h } from "../dom.js";
import { createMotion } from "../live/motion.js";
import { t } from "../say.js";
import { createRow, numberOf } from "./row.js";

/**
 * @typedef {import("../live/reading.js").Sample} Sample
 * @typedef {import("../live/reading.js").ModelReadings} ModelReadings
 * @typedef {import("./row.js").Can} Can
 * @typedef {{
 *   on(fn: (sample: Sample) => void): () => void,
 *   points(key: string): readonly { at: number, readings: import("../live/reading.js").Readings }[],
 * }} Readings
 */

/**
 * @param {{
 *   live: Readings,
 *   messages: import("../live/words.js").Messages,
 *   total: () => number | undefined,
 *   quant?: (model: ModelReadings) => string | undefined,
 *   can: (model: ModelReadings) => Can,
 *   unload: (model: ModelReadings) => Promise<unknown>,
 *   open: (model: ModelReadings) => unknown,
 *   rows?: (count: number) => void,
 *   motion?: import("../live/motion.js").Motion,
 * }} o `rows` hears how many rows there are after each drawing, to size the window.
 */
export function createDock(o) {
  const { live, messages } = o;
  const motion = o.motion ?? createMotion();
  /** @type {Map<string, ReturnType<typeof createRow>>} */
  const rows = new Map();
  const list = h("ol.lm-dock-rows", { "aria-label": t("dock.title") });
  const empty = h("p.desk-empty.lm-dock-empty", null, t("dock.empty"));
  const trouble = h("div.lm-dock-trouble", { hidden: true });
  const el = h(
    "section.lm-dock",
    { "aria-label": t("dock.title") },
    h("h1.lm-dock-title", null, t("dock.title")),
    empty,
    list,
    trouble,
  );
  /** @type {Sample | undefined} */
  let latest;

  /** Ask the person before unloading a model that is answering. @param {ModelReadings} model */
  const ask = (model) =>
    confirmDialog({
      title: t("dock.ask.title", { name: model.name }),
      body: t("dock.ask.text"),
      action: t("dock.ask.yes"),
      cancel: t("dock.ask.no"),
      danger: true,
    });

  /** @param {ModelReadings} model */
  async function unload(model) {
    const busy = latest?.busy?.includes(model.key) === true;
    if (busy && !(await ask(model))) return;
    try {
      await o.unload(model);
    } catch (error) {
      stays(model, error);
    }
  }

  /** Say that a model stays loaded, and why. @param {ModelReadings} model @param {unknown} error */
  function stays(model, error) {
    const dismiss = () => {
      trouble.hidden = true;
      trouble.replaceChildren();
      rows.get(model.key)?.button.focus();
    };
    const said = caught(error, t("dock.unloadFailed", { name: model.name }));
    trouble.replaceChildren(errorPanel(document, { ...said, look: "compact", dismiss }));
    trouble.hidden = false;
  }

  /** @param {Sample} sample */
  function draw(sample) {
    latest = sample;
    const seen = new Set(sample.models.map((m) => m.key));
    for (const [key, row] of rows)
      if (!seen.has(key)) {
        row.close();
        row.el.remove();
        rows.delete(key);
      }
    for (const model of sample.models) {
      let row = rows.get(model.key);
      if (!row) {
        row = createRow(model, {
          quant: o.quant?.(model),
          messages,
          motion,
          can: o.can(model),
          open: () => o.open(model),
          unload: () => void unload(model),
        });
        rows.set(model.key, row);
      }
      list.append(row.el);
      const points = live
        .points(model.key)
        .map((p) => ({ at: p.at, value: numberOf(p.readings.generation) }));
      row.draw(model, { total: o.total(), points, at: sample.at });
    }
    empty.hidden = rows.size > 0;
    list.hidden = rows.size === 0;
    o.rows?.(rows.size);
  }

  empty.hidden = false;
  list.hidden = true;
  const off = live.on(draw);
  return {
    el,
    draw,
    /** The row of a model. @param {string} key */
    row: (key) => rows.get(key),
    /** With no model loaded: no rows, the words that say so. */
    clear() {
      for (const row of rows.values()) row.close();
      rows.clear();
      list.replaceChildren();
      empty.hidden = false;
      list.hidden = true;
      o.rows?.(0);
    },
    close() {
      off();
      for (const row of rows.values()) row.close();
    },
  };
}
