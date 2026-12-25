import { t } from "./strings/index.js";
// The keys inside the Database surface, one table per area. The explorer and the grid take single
// keys; the editor takes Mod+Enter (run the statement), Mod+Shift+Enter (run the script),
// Mod+Shift+F (format), Mod+Shift+Y and Mod+Shift+S (commit and roll back the console's transaction,
// PG-20), and Escape only while a run goes on; the grid takes Mod+Enter (submit the
// pending changes), Mod+F (find in the result: the grid's own, never the editor's) and Mod+Z (undo a
// pending change). Mod+V is listed for the hint line but left to the browser, whose paste event the
// grid reads (grid/paste.js). Every other chord with Mod, Alt or Control is left to the desk, except
// the editor's Ctrl+Space, which view-editor.js reads itself. Pure: `actionFor` maps a key press to
// an action name, `hints` lists an area's keys.

/**
 * @typedef {"explorer" | "editor" | "grid"} Area
 * @typedef {{ key: string, mod: boolean, shift: boolean, alt: boolean }} KeyPress
 * @typedef {{ chord: string, action: string, says: string }} Binding `says` is its message's key
 */

/** @type {Record<Area, Binding[]>} */
export const BINDINGS = {
  explorer: [
    { chord: "Enter", action: "activate", says: "keys.open" },
    { chord: "ArrowRight", action: "expand", says: "" },
    { chord: "ArrowLeft", action: "collapse", says: "" },
    { chord: "ArrowDown", action: "next", says: "" },
    { chord: "ArrowUp", action: "previous", says: "" },
    { chord: "Home", action: "first", says: "" },
    { chord: "End", action: "last", says: "" },
    { chord: "n", action: "create", says: "keys.new" },
    { chord: "e", action: "edit", says: "keys.edit" },
    { chord: "Delete", action: "remove", says: "keys.remove" },
    { chord: "g", action: "refresh", says: "keys.refresh" },
    { chord: "d", action: "ddl", says: "keys.ddl" },
    { chord: "c", action: "count", says: "keys.countRows" },
    { chord: "r", action: "diagram", says: "keys.erDiagram" },
    { chord: "m", action: "maintain", says: "keys.maintenance" },
    { chord: "x", action: "routine", says: "keys.runRoutine" },
    { chord: "f", action: "searchData", says: "keys.findAValue" },
    { chord: "/", action: "filter", says: "keys.filter" },
    { chord: "u", action: "importUri", says: "keys.fromUri" },
    { chord: "o", action: "objectMenu", says: "keys.objectMenu" },
    { chord: "ContextMenu", action: "objectMenu", says: "" },
    { chord: "F2", action: "renameObject", says: "keys.rename" },
    { chord: "s", action: "editSource", says: "keys.source" },
    { chord: "p", action: "privileges", says: "keys.privileges" },
  ],
  editor: [
    { chord: "Mod+Enter", action: "run", says: "keys.runStatement" },
    { chord: "Mod+Shift+Enter", action: "runAll", says: "keys.runScript" },
    { chord: "Mod+Shift+F", action: "format", says: "keys.format" },
    // The console's transaction (features/transactions/, PG-20): Commit and Rollback.
    { chord: "Mod+Shift+Y", action: "commitTransaction", says: "" },
    { chord: "Mod+Shift+S", action: "rollbackTransaction", says: "" },
    { chord: "F2", action: "renameAtCaret", says: "" },
    // Eris in a console (features/assist/, PG-90): write, explain, fix, explain the plan.
    { chord: "Mod+I", action: "assistWrite", says: "" },
    { chord: "Mod+E", action: "assistExplain", says: "" },
    { chord: "Mod+J", action: "assistFix", says: "" },
    { chord: "Mod+Shift+H", action: "assistPlan", says: "" },
    { chord: "Escape", action: "cancel", says: "keys.cancel" },
  ],
  grid: [
    { chord: "ArrowDown", action: "down", says: "" },
    { chord: "ArrowUp", action: "up", says: "" },
    { chord: "ArrowRight", action: "right", says: "" },
    { chord: "ArrowLeft", action: "left", says: "" },
    { chord: "PageDown", action: "pageDown", says: "" },
    { chord: "PageUp", action: "pageUp", says: "" },
    { chord: "Home", action: "home", says: "" },
    { chord: "End", action: "end", says: "" },
    { chord: "Enter", action: "edit", says: "keys.edit" },
    { chord: "F2", action: "edit", says: "" },
    { chord: "v", action: "value", says: "keys.value" },
    { chord: "n", action: "null", says: "keys.null" },
    { chord: "+", action: "addRow", says: "keys.addRow" },
    { chord: "Insert", action: "addRow", says: "" },
    { chord: "Delete", action: "deleteRows", says: "keys.delete" },
    { chord: "Backspace", action: "deleteRows", says: "" },
    { chord: "u", action: "revertRows", says: "keys.revert" },
    { chord: "Mod+V", action: "paste", says: "keys.paste" },
    { chord: "D", action: "duplicateRows", says: "keys.duplicate" },
    { chord: '"', action: "fillDown", says: "keys.fillDown" },
    { chord: "Mod+Z", action: "undoChange", says: "keys.undo" },
    { chord: "p", action: "previewChanges", says: "keys.preview" },
    { chord: "Mod+Enter", action: "submitChanges", says: "keys.submit" },
    { chord: "s", action: "sort", says: "keys.sort" },
    { chord: "S", action: "addSort", says: "keys.sortByMore" },
    { chord: "f", action: "menu", says: "keys.filter" },
    { chord: "=", action: "filterCell", says: "" },
    { chord: "F", action: "clearFilters", says: "" },
    { chord: "Mod+F", action: "find", says: "keys.find" },
    { chord: "F3", action: "findNext", says: "" },
    { chord: "h", action: "hide", says: "keys.hide" },
    { chord: "H", action: "showColumns", says: "" },
    { chord: "<", action: "moveLeft", says: "" },
    { chord: ">", action: "moveRight", says: "" },
    { chord: "P", action: "pin", says: "keys.pin" },
    { chord: "w", action: "fit", says: "keys.fit" },
    { chord: "(", action: "narrower", says: "" },
    { chord: ")", action: "wider", says: "" },
    { chord: "ContextMenu", action: "menu", says: "" },
    { chord: "t", action: "record", says: "keys.record" },
    { chord: "g", action: "followKey", says: "keys.followKey" },
    { chord: "r", action: "referencingRows", says: "" },
    { chord: "b", action: "goBack", says: "" },
    { chord: "/", action: "quick", says: "keys.filter" },
    { chord: "m", action: "more", says: "keys.moreRows" },
    { chord: "[", action: "previousTab", says: "" },
    { chord: "]", action: "nextTab", says: "" },
    { chord: "Escape", action: "editor", says: "keys.back" },
  ],
};

/** Chords this surface keeps from the desk, by area. */
const CHORDS = new Set(["Mod+Enter", "Mod+Shift+Enter", "Mod+Shift+F", "Mod+F", "Mod+Z"]);
// Eris's keys in the editor (features/assist/), which no desk-wide key takes.
for (const chord of ["Mod+I", "Mod+E", "Mod+J", "Mod+Shift+H"]) CHORDS.add(chord);
// Commit and Rollback in the editor (features/transactions/), which no desk-wide key takes.
for (const chord of ["Mod+Shift+Y", "Mod+Shift+S"]) CHORDS.add(chord);

/**
 * The action a key press runs in an area, or undefined when the desk (or the field) should have it.
 * @param {Area} area
 * @param {KeyPress} press
 * @param {{ running?: boolean }} [state]
 */
export function actionFor(area, press, state = {}) {
  if (press.alt) return undefined;
  // With Mod, a letter is the same chord in either case (macOS reports Cmd+Shift+F as "f").
  const key = press.mod && press.key.length === 1 ? press.key.toUpperCase() : press.key;
  const name = `${press.mod ? "Mod+" : ""}${press.mod && press.shift ? "Shift+" : ""}${key}`;
  if (press.mod && !CHORDS.has(name)) return undefined;
  if (area === "editor" && name === "Escape" && !state.running) return undefined;
  const plain = press.shift && !press.mod && press.key.length > 1 ? undefined : name;
  return BINDINGS[area].find((binding) => binding.chord === plain)?.action;
}

/** Shift with an arrow extends the grid's selection. */
export const extending = (/** @type {KeyPress} */ press) =>
  press.shift && !press.mod && press.key.startsWith("Arrow");

/** The hint line of an area: "Enter open · n new · …". */
export function hints(/** @type {Area} */ area) {
  return BINDINGS[area]
    .filter((binding) => binding.says !== "")
    .map(({ chord, says }) => t("keys.hint", { chord, does: t(says) }))
    .join(" · ");
}

/**
 * A DOM keyboard event as a key press. Mod is Meta on macOS and Control elsewhere; either counts.
 * @param {{ key: string, metaKey: boolean, ctrlKey: boolean, shiftKey: boolean, altKey: boolean }} event
 * @returns {KeyPress}
 */
export function pressOf(event) {
  return {
    key: event.key,
    mod: event.metaKey || event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
  };
}
