// Two results compared (PG-26, ADR 0329), the compare panel's module: which two results (before and
// after, each with its console), what their rows were paired by and why, the counts, the columns
// only one side has, and a row per difference kept: added, removed, or changed with each changed
// cell showing its value before and after, in words for a screen reader too. Copy and Export write
// the difference in the app's formats.

import { el } from "../../dom.js";
import { cellText } from "../../grid-model.js";
import { t } from "../../strings/index.js";

/**
 * @typedef {import("../../compare/diff.js").Difference} Difference
 * @typedef {import("./keys.js").Why} Why
 * @typedef {{ label: string, console: string, sql: string, truncated: boolean }} Side
 * @typedef {Difference & { before: Side, after: Side, why: Why, summary: string, dialect?: import("../../sql/lexer.js").Dialect }} CompareState
 */

/** The message of each change. */
const CHANGE_WORD = {
  added: "features.compare.panel.added",
  removed: "features.compare.panel.removed",
  changed: "features.compare.panel.changed",
};

/** The message that says what the rows were paired by. @type {Record<Why, string>} */
const COMPARED_BY = {
  primary: "features.compare.panel.comparedByThePrimaryKey",
  picked: "features.compare.panel.comparedByColumns",
  position: "features.compare.panel.comparedByRowPosition",
  default: "features.compare.panel.comparedByRowPositionForWantOfAKey",
};

/** The comparison in one sentence, as the panel and the status line say it. */
export function summaryOf(/** @type {Difference} */ d, /** @type {Why} */ why) {
  const counts =
    d.total === 0
      ? t("features.compare.panel.noDifference", { count: d.counts.same })
      : t("features.compare.panel.counts", d.counts);
  return t(COMPARED_BY[why], { key: d.key.join(", "), counts });
}

/** The panel's state: the difference, the two results, and what is said of them. */
export function stateOf(
  /** @type {{ before: Side, after: Side }} */ sides,
  /** @type {Difference} */ d,
  /** @type {Why} */ why,
) {
  /** @type {CompareState} */
  const state = { ...d, ...sides, why, summary: summaryOf(d, why) };
  return state;
}

/** A cell of a difference's row: its value, or both values when it changed. */
function cell(
  /** @type {Document} */ doc,
  /** @type {import("../../compare/diff.js").DiffRow} */ row,
  /** @type {number} */ c,
  /** @type {string} */ name,
) {
  const value = (/** @type {(string | null)[] | null} */ side) => side?.[c] ?? null;
  if (!row.cells.includes(c)) {
    const shown = value(row.after ?? row.before);
    return el(doc, "td", { class: shown === null ? "null" : undefined }, cellText(shown));
  }
  const was = cellText(value(row.before));
  const now = cellText(value(row.after));
  return el(
    doc,
    "td",
    {
      class: "compare-cell",
      "aria-label": t("features.compare.panel.now", {
        name: String(name),
        was: String(was),
        now: String(now),
      }),
    },
    el(doc, "del", {}, was),
    el(doc, "ins", {}, now),
  );
}

/** @param {Document} doc @param {CompareState} state @param {(action: string, ...args: unknown[]) => unknown} act */
export function comparePanel(doc, state, act) {
  const side = (/** @type {string} */ key, /** @type {Side} */ s) =>
    el(doc, "p", { title: s.sql }, t(key, { label: s.label, console: s.console }));
  const only = [
    state.onlyBefore.length
      ? t("features.compare.panel.onlyBefore", { value: String(state.onlyBefore.join(", ")) })
      : "",
    state.onlyAfter.length
      ? t("features.compare.panel.onlyAfter", { value: String(state.onlyAfter.join(", ")) })
      : "",
  ].filter(Boolean);
  const cut = [state.before.truncated, state.after.truncated];
  const note = cut[0]
    ? cut[1]
      ? t("features.compare.panel.bothResultsHaveMoreRowsThan")
      : t("features.compare.panel.theResultBeforeHasMoreRows")
    : cut[1]
      ? t("features.compare.panel.theResultAfterHasMoreRows")
      : "";
  const button = (
    /** @type {string} */ what,
    /** @type {string} */ label,
    /** @type {string} */ action,
  ) => {
    const b = el(
      doc,
      "button",
      { type: "button", class: "desk-btn desk-btn-quiet", "data-compare": what },
      label,
    );
    b.addEventListener("click", () => act(action));
    return b;
  };
  const byPosition = state.by === "position";
  const head = [
    t("features.compare.panel.change"),
    ...(byPosition ? [t("features.compare.panel.row")] : []),
    ...state.common,
  ].map((name) => el(doc, "th", { scope: "col" }, name));
  const body = state.rows.map((row) =>
    el(
      doc,
      "tr",
      { class: `compare-${row.change}` },
      el(doc, "td", { class: "compare-change" }, t(CHANGE_WORD[row.change])),
      ...(byPosition ? [el(doc, "td", {}, row.at)] : []),
      ...state.common.map((name, c) => cell(doc, row, c, name)),
    ),
  );
  return el(
    doc,
    "div",
    { class: "compare" },
    el(
      doc,
      "div",
      { class: "compare-head" },
      el(
        doc,
        "div",
        { class: "compare-sides" },
        side("features.compare.panel.before", state.before),
        side("features.compare.panel.after", state.after),
      ),
      el(
        doc,
        "div",
        { class: "compare-actions" },
        button("copy", t("ask.copy"), "copyDifference"),
        button("export", t("index.export2"), "exportDifference"),
      ),
    ),
    el(doc, "p", { class: "compare-count", role: "status" }, state.summary),
    only.length
      ? el(
          doc,
          "p",
          { class: "compare-columns hint" },
          t("features.compare.panel.notCompared", { value: String(only.join(" ")) }),
        )
      : undefined,
    state.repeated
      ? el(
          doc,
          "p",
          { class: "compare-repeated hint" },
          t("features.compare.panel.rowsRepeatAKey", { count: state.repeated }),
        )
      : undefined,
    note ? el(doc, "p", { class: "compare-note hint" }, note) : undefined,
    state.rows.length < state.total
      ? el(
          doc,
          "p",
          { class: "compare-kept hint" },
          t("features.compare.panel.listedTheFirstOfDifferencesCopy", {
            value: state.rows.length,
            value2: state.total,
          }),
        )
      : undefined,
    state.rows.length
      ? el(
          doc,
          "div",
          {
            class: "compare-scroll",
            tabindex: "0",
            role: "region",
            "aria-label": t("features.compare.panel.theDifferencesRowByRow"),
          },
          el(
            doc,
            "table",
            { class: "desk-table compare-table" },
            el(doc, "thead", {}, el(doc, "tr", {}, ...head)),
            el(doc, "tbody", {}, ...body),
          ),
        )
      : el(doc, "p", { class: "empty" }, t("features.compare.panel.theTwoResultsHoldTheSame")),
  );
}
