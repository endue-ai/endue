// The dialog of EXPLAIN's options (PG-70), the plans feature's: a toggle per option the server's
// version has, each with what it adds; what ANALYZE does to a write said under it; an option that
// needs ANALYZE off without it and GENERIC_PLAN off with it. Explain answers with the options on,
// Cancel and Escape with nothing (view-dialog.js).

import { el } from "../../dom.js";
import { t } from "../../strings/index.js";

/**
 * @typedef {{ name: string, hint: string, needs?: "ANALYZE", not?: "ANALYZE" }} Shown
 * @typedef {{ connection: string, version: number, options: Shown[], on: string[] }} OptionsModel
 */

/** "PostgreSQL 17" from 170012. */
const release = (/** @type {number} */ version) => `PostgreSQL ${Math.floor(version / 10000)}`;

export const SAFETY = () => t("features.plans.optionsDialog.analyzeRunsTheStatementAWrite");

/**
 * @param {Document} doc
 * @param {OptionsModel} model
 * @param {(answer?: unknown) => void} done
 */
export function optionsDialog(doc, model, done) {
  const on = new Set(model.on);
  /** @type {Map<string, HTMLInputElement>} */
  const boxes = new Map();
  const rows = model.options.map((option) => {
    const box = /** @type {HTMLInputElement} */ (
      el(doc, "input", {
        type: "checkbox",
        class: "desk-check",
        name: option.name,
        ...(option.name === "ANALYZE" ? { "aria-describedby": "plan-options-safety" } : {}),
      })
    );
    box.checked = on.has(option.name);
    boxes.set(option.name, box);
    const { hint } = option;
    const said = option.needs
      ? t("features.plans.optionsDialog.needsAnalyze", { hint })
      : option.not
        ? t("features.plans.optionsDialog.notWithAnalyze", { hint })
        : hint;
    return el(
      doc,
      "label",
      { class: "check plan-option" },
      box,
      el(doc, "span", { class: "plan-option-name" }, option.name),
      el(doc, "span", { class: "hint" }, said),
    );
  });
  const analyze = boxes.get("ANALYZE");
  /** Options that need ANALYZE follow it; GENERIC_PLAN goes the other way. */
  const follow = () => {
    const analyzing = analyze?.checked ?? false;
    for (const option of model.options) {
      const box = boxes.get(option.name);
      if (!box) continue;
      box.disabled =
        (option.needs === "ANALYZE" && !analyzing) || (option.not === "ANALYZE" && analyzing);
    }
  };
  analyze?.addEventListener("change", follow);
  follow();
  const cancel = el(
    doc,
    "button",
    { type: "button", class: "desk-btn desk-btn-quiet" },
    t("features.plans.optionsDialog.cancel"),
  );
  cancel.addEventListener("click", () => done());
  const form = /** @type {HTMLFormElement} */ (
    el(
      doc,
      "form",
      { class: "dialog plan-options", "aria-labelledby": "plan-options-title" },
      el(
        doc,
        "h2",
        { id: "plan-options-title" },
        t("features.plans.optionsDialog.explainWithOptions"),
      ),
      el(
        doc,
        "p",
        { class: "hint" },
        t("features.plans.optionsDialog.rememberedForThisConnection", {
          connection: String(model.connection),
          value: String(release(model.version)),
        }),
      ),
      el(
        doc,
        "fieldset",
        { class: "plan-option-list" },
        el(doc, "legend", { class: "sr-only" }, t("features.plans.optionsDialog.options")),
        ...rows,
      ),
      el(
        doc,
        "p",
        { class: "hint plan-safety", id: "plan-options-safety", role: "note" },
        SAFETY(),
      ),
      el(
        doc,
        "p",
        { class: "buttons" },
        cancel,
        el(
          doc,
          "button",
          { type: "submit", class: "desk-btn desk-btn-primary" },
          t("features.plans.optionsDialog.explain"),
        ),
      ),
    )
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    // An option off for now (it needs ANALYZE) stays on for the next time it applies.
    done([...boxes].filter(([, box]) => box.checked).map(([name]) => name));
  });
  return form;
}
