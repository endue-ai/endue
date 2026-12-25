// The Format SQL preview's DOM: the style in force in words, then the sample as Format lays it out,
// in the editor's monospace font, scrolling inside the panel when it is wider or longer than it.
// Colours and sizes come from the theme through format.css's classes.

import { el } from "../../dom.js";
import { t } from "../../strings/index.js";

/**
 * @typedef {import("../../sql/layout/style.js").Style} Style
 * @typedef {{ text: string, style: Style }} PreviewState
 */

const KEYWORDS = {
  upper: "features.format.panel.keywordsInUpperCase",
  lower: "features.format.panel.keywordsInLowerCase",
  preserve: "features.format.panel.keywordsAsTyped",
};
const COMMAS = {
  last: "features.format.panel.commasLast",
  first: "features.format.panel.commasFirst",
};
const AND_OR = {
  before: "features.format.panel.andAndOrBefore",
  after: "features.format.panel.andAndOrAfter",
};
const JOINS = {
  flat: "features.format.panel.joinsUnderFrom",
  indented: "features.format.panel.joinsIndented",
};
const ONE_LINE = {
  clause: "features.format.panel.aClauseALine",
  statement: "features.format.panel.aStatementALine",
  item: "features.format.panel.anItemALine",
};
const LISTS = {
  indent: "features.format.panel.listsIndented",
  align: "features.format.panel.listsAligned",
};

/** The style in words, in the order the settings list it. */
export function styleWords(/** @type {Style} */ style) {
  return [
    t(KEYWORDS[style.keywordCase]),
    t("features.format.panel.indent", { width: style.indent }),
    t("features.format.panel.width", { width: style.lineWidth }),
    t(COMMAS[style.comma]),
    t(AND_OR[style.andOr]),
    t(JOINS[style.joins]),
    t(ONE_LINE[style.oneLine]),
    t(LISTS[style.lists]),
  ].join(" · ");
}

/**
 * @param {Document} doc
 * @param {PreviewState} state
 */
export function previewView(doc, state) {
  return el(
    doc,
    "section",
    { class: "format-preview", "aria-label": t("features.format.panel.formatSqlPreview") },
    el(
      doc,
      "p",
      { class: "format-style" },
      t("features.format.panel.postgresql", { value: String(styleWords(state.style)) }),
    ),
    el(
      doc,
      "pre",
      {
        class: "format-sample desk-code",
        tabindex: "0",
        "aria-label": t("features.format.panel.theSampleFormatted"),
      },
      state.text,
    ),
    el(
      doc,
      "p",
      { class: "format-hint" },
      t("features.format.panel.theFormatSettingsOfDatabaseSet"),
    ),
  );
}
