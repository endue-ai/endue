// Paste, duplicate, fill down, clear and undo in the grid (PG-43, #470): each works on the grid on
// screen (view.grid: where its cells land and the text read, in a worker when it is big, grid/
// paste.js), is planned on the pending changes of the result shown (edit/cells.js, edit/
// duplicate.js) and, unless a value is refused, applied as one undoable step (edits.js). A paste of
// more than 1,000 cells asks first. Nothing runs until Submit. Database: paste takes `text` (an
// agent's paste, under the same refusals); without it the clipboard is read where the desk lets the
// page. No DOM.

import { applyCells, fillDownValues, PASTE_ASK, planCells, refusalOf } from "../../edit/cells.js";
import { duplicateRows } from "../../edit/duplicate.js";
import { formatCount } from "../../format.js";
import { inEnglish, t } from "../../strings/index.js";

/**
 * @typedef {import("../../feature-host.js").Deps} Deps
 * @typedef {import("../../edit/cells.js").At} At
 * @typedef {import("../../edit/cells.js").Plan} Plan
 * @typedef {import("../../edit/paste-text.js").Pasted} Pasted
 */

const cells = (/** @type {number} */ count) => t("features.paste.index.cells", { count });
const rows = (/** @type {number} */ count) => t("features.paste.index.rows", { count });
const listed = (/** @type {string[]} */ names) =>
  names.length < 2
    ? (names[0] ?? "")
    : t("features.paste.index.namesAndLast", {
        names: names.slice(0, -1).join(", "),
        last: names.at(-1) ?? "",
      });
/** Two sentences, one after the other. */
const both = (/** @type {string} */ first, /** @type {string} */ second) =>
  t("features.paste.index.sentences", { first, second });

/** An operation of the grid on screen: no grid throws what to do, words are a refusal. */
async function onGrid(
  /** @type {Deps} */ deps,
  /** @type {string} */ op,
  /** @type {Record<string, unknown>} */ args = {},
) {
  const got = await deps.view.grid?.(op, args);
  if (got === undefined) throw new Error(t("features.paste.index.noResultIsOnScreenRun"));
  if (typeof got === "string") throw new Error(got);
  return got;
}

/** The result on screen when its rows can change, and where its selection is. */
async function selected(/** @type {Deps} */ deps) {
  const { state, set } = await deps.consoles.edits.ready();
  const at = /** @type {At} */ (await onGrid(deps, "cells"));
  return { state, set, at };
}

/** Apply a plan as one step, unless a value of it is refused; answers what was done, said. */
function apply(
  /** @type {Deps} */ deps,
  /** @type {import("../../edits.js").EditState} */ state,
  /** @type {Plan} */ plan,
  /** @type {string} */ words,
) {
  deps.consoles.edits.step(state, (changes, target, set) => applyCells(changes, target, set, plan));
  deps.say(words);
  return inEnglish(words);
}

/** Paste text (the clipboard's when none is given) from the caret. */
async function paste(/** @type {Deps} */ deps, /** @type {unknown} */ given) {
  const { state, set, at } = await selected(deps);
  const text =
    typeof given === "string"
      ? given
      : /** @type {{ text: string }} */ (await onGrid(deps, "clipboard")).text;
  if (text === "") throw new Error(t("features.paste.index.nothingToPasteTheClipboardHolds"));
  const read = /** @type {Pasted} */ (await onGrid(deps, "readPaste", { text }));
  const { target, changes } = state;
  const plan = planCells({ target, set, changes, at, values: read.rows });
  const refused = refusalOf(plan, "pasted");
  if (refused) throw new Error(refused);
  if (plan.cells.length > PASTE_ASK) {
    const ok = await deps.confirm(
      t("features.paste.index.pasteCells", { value: String(formatCount(plan.cells.length)) }),
      [
        t(
          plan.added
            ? "features.paste.index.bySomeNewPendingUntilSubmit"
            : "features.paste.index.byPendingUntilSubmit",
          {
            rows: rows(plan.rows),
            columns: t("features.paste.index.columns", { count: plan.width }),
            added: plan.added,
          },
        ),
      ],
      t("ask.paste"),
    );
    if (!ok) throw deps.cancelled(t("features.paste.index.notPastedNothingChanged"));
  }
  const words = t(
    plan.added
      ? "features.paste.index.pastedIntoSomeNew"
      : "features.paste.index.pastedIntoPendingUntilSubmit",
    { cells: cells(plan.cells.length), rows: rows(plan.rows), added: plan.added },
  );
  return apply(
    deps,
    state,
    plan,
    plan.header ? both(t("features.paste.index.theFirstLineNamesTheColumns"), words) : words,
  );
}

/** Fill the block's top row down into the rows below it in the block. */
async function fillDown(/** @type {Deps} */ deps) {
  const { state, set, at } = await selected(deps);
  const fill = fillDownValues(set, state.changes, at);
  const plan = planCells({ target: state.target, set, changes: state.changes, ...fill });
  const refused = refusalOf(plan, "filled");
  if (refused) throw new Error(refused);
  const words = t("features.paste.index.filledDownPendingUntilSubmit", {
    count: plan.cells.length,
  });
  return apply(deps, state, plan, words);
}

/** Set every selected cell to NULL. */
async function clear(/** @type {Deps} */ deps) {
  const { state, set, at } = await selected(deps);
  const plan = planCells({
    target: state.target,
    set,
    changes: state.changes,
    at,
    values: [[null]],
  });
  const refused = refusalOf(plan, "cleared");
  if (refused) throw new Error(refused);
  const words = t("features.paste.index.setToNullPendingUntilSubmit", {
    count: plan.cells.length,
  });
  return apply(deps, state, plan, words);
}

/** Duplicate the selected rows as pending rows at the end. */
async function duplicate(/** @type {Deps} */ deps) {
  const { state, at } = await selected(deps);
  const picked = at.order.slice(at.top, at.bottom + 1);
  if (picked.length === 0) throw new Error(t("features.paste.index.selectARowToDuplicateFirst"));
  const done = deps.consoles.edits.step(state, (changes, target, set) =>
    duplicateRows(changes, target, set, picked),
  );
  let words = t("features.paste.index.duplicated", { count: done.added });
  if (done.left.length)
    words = both(
      words,
      t("features.paste.index.takeTheirDefault", {
        count: done.left.length,
        names: listed(done.left),
      }),
    );
  if (done.keys.length)
    words = both(
      words,
      t("features.paste.index.changeBeforeSubmitAKeyMust", { names: listed(done.keys) }),
    );
  deps.say(words);
  return inEnglish(words);
}

/** Take back the last pending change of the result on screen. */
function undo(/** @type {Deps} */ deps) {
  const words = deps.consoles.edits.undo()
    ? t("features.paste.index.tookBackTheLastPendingChange")
    : t("features.paste.index.nothingToUndo");
  deps.say(words);
  return inEnglish(words);
}

/** @type {import("../../feature-host.js").Feature} */
export const feature = {
  id: "paste",
  commands: (deps) => ({
    "endue.database.paste": ({ text }) => paste(deps, text),
    "endue.database.duplicate-rows": () => duplicate(deps),
    "endue.database.fill-down": () => fillDown(deps),
    "endue.database.clear-cells": () => clear(deps),
    "endue.database.undo-change": () => undo(deps),
  }),
  actions: (deps) => ({
    pasteText: (/** @type {string} */ text) => paste(deps, text),
    duplicateRows: () => duplicate(deps),
    fillDown: () => fillDown(deps),
    clearCells: () => clear(deps),
    undoChange: () => undo(deps),
  }),
};
