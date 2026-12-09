// The export's options dialog (PG-61): the fields the format reads (export/options.js), filled with
// its last options; for an .xlsx, every result of the console as a sheet each; and a note when the
// result holds fewer rows than the server has. Export… answers the options (then the save dialog
// asks where); Cancel and Escape answer nothing.

import { el } from "../../dom.js";
import { has, t } from "../../strings/index.js";

/**
 * @typedef {import("../../export/options.js").ExportOptions} ExportOptions
 * @typedef {{
 *   format: string, label: string, fields: (keyof ExportOptions)[], options: ExportOptions,
 *   table: string, rows: number, partial: boolean, results: number,
 * }} OptionsModel
 */

/** What a choice offers: its value, and the message that names it or its name in every language. */
const CHOICES = /** @type {Record<string, string[][]>} */ ({
  delimiter: [
    [",", "features.export.dialog.comma"],
    [";", "features.export.dialog.semicolon"],
    ["\t", "features.export.dialog.tab"],
    ["|", "features.export.dialog.bar"],
    [" ", "features.export.dialog.space"],
  ],
  quote: [
    ["needed", "features.export.dialog.whenNeeded"],
    ["always", "features.export.dialog.always"],
    ["never", "features.export.dialog.never"],
  ],
  lineEnding: [
    ["lf", "LF (\\n)"],
    ["crlf", "CRLF (\\r\\n)"],
  ],
  encoding: [
    ["utf-8", "UTF-8"],
    ["utf-16le", "UTF-16 LE"],
    ["utf-16be", "UTF-16 BE"],
  ],
});
/** Each option, as the message that names it. */
const NAMES = /** @type {Record<keyof ExportOptions, string>} */ ({
  delimiter: "features.export.dialog.delimiter",
  quote: "features.export.dialog.quoting",
  header: "features.export.dialog.aFirstRowOfColumnNames",
  null: "features.export.dialog.nullAs",
  lineEnding: "features.export.dialog.lineEnding",
  encoding: "features.export.dialog.encoding",
  bom: "features.export.dialog.aByteOrderMark",
  table: "index.table",
  batch: "features.export.dialog.rowsPerInsert",
  head: "features.export.dialog.firstLine",
  row: "features.export.dialog.eachRow",
  separator: "features.export.dialog.betweenRows",
  foot: "features.export.dialog.lastLine",
});

/**
 * @param {Document} doc
 * @param {OptionsModel} model
 * @param {(answer?: unknown) => void} done
 */
export function optionsDialog(doc, model, done) {
  const o = model.options;
  /** @type {Array<() => [string, unknown]>} */
  const reads = [];
  const fields = model.fields.map((key) => {
    const value = o[key];
    if (typeof value === "boolean") {
      const box = /** @type {HTMLInputElement} */ (
        el(doc, "input", { type: "checkbox", class: "desk-check", name: key })
      );
      box.checked = value;
      reads.push(() => [key, box.checked]);
      return el(doc, "label", { class: "check" }, box, ` ${t(NAMES[key])}`);
    }
    const items = CHOICES[key];
    /** @type {HTMLInputElement | HTMLSelectElement} */
    let control;
    if (items) {
      const select = /** @type {HTMLSelectElement} */ (
        el(doc, "select", { class: "desk-field", name: key })
      );
      const known = items.some(([v]) => v === value);
      for (const [v, text] of known ? items : [...items, [String(value), `"${value}"`]])
        select.append(
          el(doc, "option", { value: v ?? "" }, text && has(text) ? t(text) : (text ?? "")),
        );
      select.value = String(value);
      control = select;
    } else {
      const number = key === "batch";
      control = /** @type {HTMLInputElement} */ (
        el(doc, "input", {
          class: "desk-field",
          name: key,
          type: number ? "number" : "text",
          ...(number ? { min: "1", max: "10000", step: "1" } : {}),
          ...(key === "table" && model.table ? { placeholder: model.table } : {}),
          ...(key === "row"
            ? {
                required: true,
                placeholder: t("features.export.dialog.copy", { id: "{id}", name: "{name}" }),
              }
            : {}),
          spellcheck: "false",
        })
      );
      control.value = String(value);
    }
    const input = control;
    reads.push(() => [key, key === "batch" ? Number(input.value) : input.value]);
    return el(doc, "label", {}, el(doc, "span", {}, t(NAMES[key])), control);
  });
  const sheets = /** @type {HTMLInputElement} */ (
    el(doc, "input", { type: "checkbox", class: "desk-check", name: "sheets" })
  );
  const many =
    model.results > 1
      ? el(
          doc,
          "label",
          { class: "check" },
          sheets,
          t("features.export.dialog.everyResultOfTheConsoleA", { results: String(model.results) }),
        )
      : undefined;
  const notes = [
    el(
      doc,
      "p",
      { class: "hint" },
      t("features.export.dialog.youChooseWhereTheFileGoes", { count: model.rows }),
    ),
    model.format === "template"
      ? el(
          doc,
          "p",
          { class: "hint" },
          t("features.export.dialog.inEachRowOrIsA", { column: "{column}", 1: "{1}" }),
        )
      : undefined,
    model.partial
      ? el(
          doc,
          "p",
          { class: "hint", "data-part": "partial" },
          t("features.export.dialog.theServerHasMoreRowsThan"),
        )
      : undefined,
  ];
  const cancel = el(
    doc,
    "button",
    { type: "button", class: "desk-btn desk-btn-quiet" },
    t("features.export.dialog.cancel"),
  );
  cancel.addEventListener("click", () => done());
  const submit = el(
    doc,
    "button",
    { type: "submit", class: "desk-btn desk-btn-primary" },
    t("features.export.dialog.export"),
  );
  const form = /** @type {HTMLFormElement} */ (
    el(
      doc,
      "form",
      { class: "dialog export-options", "aria-labelledby": "export-options-title" },
      el(
        doc,
        "h2",
        { id: "export-options-title" },
        t("features.export.dialog.exportAs", { label: String(model.label) }),
      ),
      ...fields,
      many,
      ...notes,
      el(doc, "p", { class: "buttons" }, cancel, submit),
    )
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    done({
      options: Object.fromEntries(reads.map((read) => read())),
      sheets: sheets.checked ? "all" : "shown",
    });
  });
  return form;
}
