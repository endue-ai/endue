// Measure in My models: what a file's row says of its memory, the button beside Load, and a run while
// it goes on.
import { caught, errorPanel } from "@endue-ai/ui";
import { h, icon } from "../dom.js";
import { FIT_WORDS } from "../memory.js";

/**
 * @typedef {import("../app.js").App & { measure: import("./measure.js").Measure }} App
 * @typedef {import("../library.js").LocalModel} LocalModel
 * @typedef {import("../engine.js").LoadConfig} LoadConfig
 */

/** What was measured or estimated of a file, in sentences. @param {App} app @param {import("./verdict.js").Verdict} verdict */
export const verdictLines = ({ measure: { words } }, verdict) => [
  verdict.record ? h("span.lm-verdict-said", null, words.result(verdict.record)) : null,
  h("span.lm-verdict-note", null, words.estimate(verdict)),
];

/** A file's memory, in the library's table. @param {App} app @param {LocalModel} m */
export function verdictCell(app, m) {
  const verdict = app.measure.verdict(m);
  const { fit } = verdict;
  return h(
    "div.lm-verdict",
    null,
    fit === "unknown" ? null : h("span.lm-fit-chip", { dataset: { fit } }, FIT_WORDS[fit]),
    verdictLines(app, verdict),
  );
}

/** Whether this is the file being measured. @param {App} app @param {string} path */
export const isMeasuring = (app, path) => app.S.get().measuring?.path === path;

/** Ends the run. @param {App} app */
export const stopButton = (app) =>
  h(
    "button.desk-btn",
    { type: "button", onClick: () => void app.measure.stop() },
    icon("stop"),
    app.measure.words.t("measure.stop"),
  );

/** Starts a run. @param {App} app @param {LocalModel} m @param {() => LoadConfig} config */
export function measureButton(app, m, config) {
  const { measuring } = app.S.get();
  const { t } = app.measure.words;
  return h(
    "button.desk-btn.lm-measure-btn",
    {
      type: "button",
      disabled: measuring !== null,
      title: measuring ? t("measure.busy", { name: measuring.name }) : t("measure.title"),
      onClick: async () => {
        await app.local.saveConfig(m.path, config());
        await app.measure.begin(m, config());
      },
    },
    icon("gauge"),
    t("measure.button"),
  );
}

/** How far a run is, of 1. @param {import("../state.js").Measuring} measuring */
function shareOf({ step, prompt, repeat = 1, of = 1 }) {
  if (step === "check" || step === "ask") return 0;
  if (step === "load") return 0.1;
  if (step === "unload") return 1;
  return 0.2 + ((prompt === "long" ? of : 0) + repeat - 1) * (0.8 / (2 * of));
}

/** The run of a file, or what ended its last one. @param {App} app @param {string} path */
export function runStatus(app, path) {
  const { measuring, measureError } = app.S.get();
  if (measuring?.path === path)
    return h(
      "div.lm-measuring",
      { role: "status" },
      h(
        "div.lm-measuring-row",
        null,
        h("span.lm-spinner", { "aria-hidden": "true" }),
        h("span.lm-measuring-step", null, app.measure.words.step(measuring)),
        stopButton(app),
      ),
      h(
        "div.desk-progress.lm-engine-bar",
        { "aria-hidden": "true" },
        h("span", { style: { width: `${Math.round(shareOf(measuring) * 100)}%` } }),
      ),
    );
  if (measureError?.path === path) return errorPanel(document, caught(measureError.error));
  return null;
}
