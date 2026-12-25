// One loaded model in the dock: its name and quantisation, its speed now with a line of the last
// minute, a context bar and a memory bar against the computer's memory with the pressure word, and
// Unload. Bars ease to their new length and the speed counts to its new value over the motion token,
// at once under reduced motion (ADR 0413: this motion is the reading's own).
import { h } from "../dom.js";
import { createSpark } from "../live/spark.js";
import { valueText } from "../live/words.js";
import { quantOf } from "../models.js";
import { t } from "../say.js";

/** The line shows the last minute. */
export const LINE_MS = 60_000;
/** Pressure words at or past which memory is short. */
const SHORT = new Set(["warning", "critical"]);

/**
 * @typedef {import("../live/reading.js").ModelReadings} ModelReadings
 * @typedef {import("../live/reading.js").Reading} Reading
 * @typedef {import("../live/words.js").Messages} Messages
 * @typedef {{ unload: "yes" | "eject" | "no" }} Can How the model is unloaded: through Ollama, through
 *   the app's own eject (a built-in engine), or not at all.
 */

/** A reading's number, or undefined. @param {Reading | undefined} r */
export const numberOf = (r) =>
  r && "value" in r && typeof r.value === "number" ? r.value : undefined;
/** A reading's word, or undefined. @param {Reading | undefined} r */
const wordOf = (r) => (r && "value" in r && typeof r.value === "string" ? r.value : undefined);

/** A bar: its track and fill, a meter for readers. @param {string} cls */
function bar(cls) {
  const fill = h("span.lm-dock-fill");
  const el = h(
    `span.lm-dock-bar.${cls}`,
    { role: "meter", "aria-valuemin": "0", "aria-valuemax": "100" },
    fill,
  );
  return {
    el,
    fill,
    /** @param {number} part 0 to 1 */
    set(part) {
      const pct = Math.round(Math.max(0, Math.min(1, part)) * 1000) / 10;
      fill.style.inlineSize = `${pct}%`;
      el.setAttribute("aria-valuenow", String(Math.round(pct)));
    },
  };
}

/**
 * @param {ModelReadings} model
 * @param {{
 *   quant?: string,
 *   messages: Messages,
 *   motion: import("../live/motion.js").Motion,
 *   can: Can,
 *   open: () => void,
 *   unload: () => void,
 * }} o
 */
export function createRow(
  model,
  { quant = quantOf(model.name) ?? quantOf(model.key), messages, motion, can, open, unload },
) {
  const name = h("span.lm-dock-name", null, model.name);
  const button = h(
    "button.desk-row.lm-dock-open",
    { type: "button", onClick: open },
    name,
    quant ? h("span.lm-dock-quant", null, quant) : null,
  );
  const speed = h("span.lm-dock-speed", { dataset: { reading: "generation" } });
  const spark = createSpark();
  const context = bar("lm-dock-context");
  const contextText = h("span.lm-dock-value", { dataset: { reading: "context" } });
  const memory = bar("lm-dock-memory");
  const memoryText = h("span.lm-dock-value", { dataset: { reading: "memory" } });
  const pressure = h("span.lm-dock-pressure", { dataset: { reading: "pressure" } });
  const short = h("p.lm-dock-short", { role: "status", hidden: true });
  const action =
    can.unload === "no"
      ? h("span.lm-dock-nounload", null, t("dock.noUnload"))
      : h(
          "button.desk-btn.desk-btn-quiet.lm-dock-unload",
          { type: "button", onClick: unload },
          t("dock.unload"),
        );
  const el = h(
    "li.lm-dock-row",
    { dataset: { model: model.key }, role: "group" },
    h("div.lm-dock-top", null, button, action),
    h("div.lm-dock-line", null, h("span.lm-dock-label", null, t("dock.speed")), spark.el, speed),
    h(
      "div.lm-dock-line",
      null,
      h("span.lm-dock-label", null, t("dock.context")),
      context.el,
      contextText,
    ),
    h(
      "div.lm-dock-line",
      null,
      h("span.lm-dock-label", null, t("dock.memory")),
      memory.el,
      memoryText,
      pressure,
    ),
    short,
  );
  /** Where each moving value is now, and what stops its way. */
  const now = { speed: 0, context: 0, memory: 0 };
  /** @type {(() => void)[]} */
  let stops = [];

  return {
    el,
    button,
    /**
     * Draw the row's readings of this sample.
     * @param {ModelReadings} m
     * @param {{ total: number | undefined, points: readonly { at: number, value: number | undefined }[], at: number }} o
     */
    draw(m, { total, points, at }) {
      for (const stop of stops) stop();
      const r = m.readings;
      const tps = numberOf(r.generation);
      const used = numberOf(r.context);
      const size = numberOf(r.contextSize);
      const held = numberOf(r.memory);
      const level = wordOf(r.pressure);
      const speedWords = tps === undefined ? t("dock.none") : valueText(messages, tps, "tokens/s");
      const contextWords =
        used === undefined
          ? t("dock.none")
          : size
            ? t("dock.contextOf", {
                used: valueText(messages, used, "tokens"),
                size: valueText(messages, size, "tokens"),
              })
            : valueText(messages, used, "tokens");
      const memoryWords = held === undefined ? t("dock.none") : valueText(messages, held, "bytes");
      const levelWords = level ? valueText(messages, level, "") : t("dock.none");
      speed.dataset.value = String(tps ?? "");
      contextText.dataset.value = String(used ?? "");
      memoryText.dataset.value = String(held ?? "");
      pressure.dataset.value = level ?? "";
      contextText.textContent = contextWords;
      memoryText.textContent = memoryWords;
      pressure.textContent = levelWords;
      const isShort = level !== undefined && SHORT.has(level);
      el.toggleAttribute("data-short", isShort);
      short.hidden = !isShort;
      short.textContent = isShort ? t("dock.short", { name: m.name }) : "";
      spark.draw(points, { now: at, spanMs: LINE_MS, label: t("dock.line", { name: m.name }) });
      el.setAttribute(
        "aria-label",
        t("dock.row", {
          name: m.name,
          speed: speedWords,
          context: contextWords,
          memory: memoryWords,
          pressure: levelWords,
        }),
      );
      stops = [
        motion.run(now.speed, tps ?? 0, (v) => {
          now.speed = v;
          speed.textContent = tps === undefined ? speedWords : valueText(messages, v, "tokens/s");
        }),
        motion.run(now.context, used && size ? used / size : 0, (v) => {
          now.context = v;
          context.set(v);
        }),
        motion.run(now.memory, held && total ? held / total : 0, (v) => {
          now.memory = v;
          memory.set(v);
        }),
      ];
    },
    close() {
      for (const stop of stops) stop();
    },
  };
}
