// The DOM of the Database surface: the header (the connection on screen, its environment tag and
// read-only mark, the buttons), the explorer and its filter on the left, the console (a highlighted
// editor with autocomplete, a table's filter and pages, an object's DDL, or a feature's panel) over
// the results on the right, the result's toolbar (row filter, record view, value viewer, pages,
// pending changes), the dialogs (connection, password, value, the changes' SQL, the features'), and a hint line
// and a status live region at the bottom. Mod chords other than the surface's own are never
// prevented, so the desk's keymap gets them.

import { showStatus } from "@endue-ai/ui";
import { chartClient } from "./chart/client.js";
import { createCharts } from "./chart/view.js";
import { copyText } from "./clipboard.js";
import { engineOf } from "./engines/index.js";
import { dialogsOf, panelsOf } from "./feature-host.js";
import * as all from "./features/index.js";
import { hints } from "./keys.js";
import { modal } from "./modal.js";
import { rowsLine, whole } from "./rows/window.js";
import { again, t } from "./strings/index.js";
import { renderStaticMessages } from "./strings/markup.js";
import { createActions } from "./view-actions.js";
import { createBars, turnable } from "./view-bars.js";
import { createDialogs } from "./view-dialog.js";
import { createEditor } from "./view-editor.js";
import { createForms } from "./view-form.js";
import { createGrid } from "./view-grid.js";
import { createImportView } from "./view-import.js";
import { createPanelBox, linkStyles } from "./view-panel.js";
import { createTree } from "./view-tree.js";
import { createValueViewer } from "./view-value.js";

/**
 * @typedef {import("./database.js").View} View
 * @typedef {import("./consoles.js").Console} Console
 * @typedef {import("./engines/common.js").Connection} Connection
 * @typedef {(action: string, ...args: unknown[]) => unknown} Act
 */

/** How long the explorer's filter waits for the next letter. */
const FILTER_MS = 120;

/**
 * @param {Document} doc
 * @param {Act} act Runs one of the controller's actions by name.
 * @param {import("./feature-host.js").Feature[]} [features] features/index.js's unless given.
 * @param {{ startWorker?: import("./grid/rows-client.js").StartWorker }} [options] The SDK's
 *   worker starter, for the grid's large results (main.js); without it they are ordered here.
 * @returns {View}
 */
export function createView(doc, act, features = Object.values(all), options = {}) {
  renderStaticMessages(doc);
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const input = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (byId(id));
  const editorEl = /** @type {HTMLTextAreaElement} */ (byId("editor"));
  const editorBox = byId("editor-box");
  const tableBar = /** @type {HTMLFormElement} */ (byId("table-bar"));
  const [where, order, filter, quick] = ["where", "order", "filter", "quick"].map(input);
  const [statusEl, notice] = [byId("status"), byId("notice")];
  const tabsEl = byId("tabs");
  const record = byId("record");
  const previewForm = /** @type {HTMLFormElement} */ (byId("preview"));
  // The footer keeps to one line, so a long sentence is cut there; its title holds all of it. A
  // failure is said over it, whole, until it is put away or something else is said.
  const say = (/** @type {import("@endue-ai/ui").Status} */ said) => {
    const text = typeof said === "string" ? said : "";
    statusEl.textContent = text;
    statusEl.title = text;
    showStatus(notice, typeof said === "string" ? null : said);
  };
  /** @type {Console | null} */
  let shown = null;
  /** What the grid drew last, so a redraw of the same run keeps its sort and cursor. */
  let drawn = "";
  /** The results whose editability was asked for, so it is asked once. */
  let asked = "";

  // With nothing open the work pane names the connection the explorer's cursor is in.
  const empty = byId("empty");
  const pick = empty.dataset.message ?? "";
  const tree = createTree(
    doc,
    byId("tree"),
    (action, ...args) => (action === "filter" ? filter.focus() : act(action, ...args)),
    (row) => {
      empty.textContent = row ? t("view.noConsole", { name: row.label }) : t(pick);
    },
  );
  const copy = (/** @type {string} */ text, /** @type {string | undefined} */ html) =>
    copyText(doc, text, html);
  const grid = createGrid(
    doc,
    byId("result"),
    (action, ...args) => {
      if (action === "say") say(/** @type {import("@endue-ai/ui").Status} */ (args[0]));
      else if (action === "editor") editorEl.focus();
      else if (action === "previousTab" || action === "nextTab")
        act("tab", (shown?.tab ?? 0) + (action === "nextTab" ? 1 : -1));
      else if (action === "value") openValue(/** @type {never} */ (args[0]));
      else if (action === "showSet")
        act("tab", shown?.shown?.tabs.findIndex((t) => t.set === args[0]) ?? -1);
      else if (action === "quick") quick.focus();
      else if (action === "sort") act("page", { sort: args[0] });
      else if (action === "filters") act("page", { filters: args[0] });
      else if (action === "recordChanged") record.setAttribute("aria-pressed", String(args[0]));
      else return act(action, ...args);
      return undefined;
    },
    options,
  );
  const values = createValueViewer(doc, act, () => grid.focus(), options.startWorker);
  /** The value viewer on a cell, with its column's type OID (a built-in geometric type's shape). */
  const openValue = (/** @type {ReturnType<typeof grid.cursorCell>} */ cell) =>
    values.open(cell && { ...cell, oid: shown?.shown?.tabs[shown.tab]?.set?.types?.[cell.col] });
  const editor = createEditor(
    doc,
    { box: editorBox, editor: editorEl, layer: byId("highlight"), list: byId("complete") },
    (action, ...args) =>
      action === "say"
        ? say(/** @type {import("@endue-ai/ui").Status} */ (args[0]))
        : act(action, ...args),
    () => shown?.running ?? false,
  );
  const charts = createCharts(doc, act, options.startWorker);
  const forms = createForms(doc, act);
  const imports = createImportView(doc, act);
  const bars = createBars(doc);
  const panels = createPanelBox(doc, byId("panel-box"), panelsOf(features), act);
  linkStyles(doc, features);
  const dialogs = createDialogs(doc, doc.querySelector("main") ?? doc.body, dialogsOf(features));

  for (const button of doc.querySelectorAll("[data-act]"))
    button.addEventListener("click", () =>
      act(/** @type {HTMLElement} */ (button).dataset.act ?? ""),
    );
  createActions(
    doc,
    { nav: byId("actions"), more: byId("actions-more"), menu: byId("actions-menu") },
    act,
  );
  // Reading a large output in the result worker shows a bar after 300 ms, with Cancel (#38).
  byId("reading")?.addEventListener("desk-cancel", () => act("cancel"));
  // A COPY through standard input or output shows its bytes, with Cancel (copy/console.js).
  byId("copying")?.addEventListener("desk-cancel", () => act("cancel"));
  for (const button of doc.querySelectorAll("[data-page]"))
    button.addEventListener("click", () =>
      act("page", { delta: Number(/** @type {HTMLElement} */ (button).dataset.page) }),
    );
  for (const button of doc.querySelectorAll("[data-console-page]"))
    button.addEventListener("click", () =>
      act("page", { delta: Number(/** @type {HTMLElement} */ (button).dataset.consolePage) }),
    );
  byId("count").addEventListener("click", () => act("page", { count: true }));
  tableBar.addEventListener("submit", (event) => {
    event.preventDefault();
    act("page", { where: where.value, order: order.value });
  });
  // The explorer draws every row a filter keeps, so it waits for a pause in the typing.
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let typed;
  const filterNow = () => {
    clearTimeout(typed);
    typed = undefined;
    act("filter", filter.value);
  };
  filter.addEventListener("input", () => {
    clearTimeout(typed);
    typed = setTimeout(filterNow, FILTER_MS);
  });
  filter.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Enter") {
      event.preventDefault();
      if (event.key === "Escape" && filter.value) {
        filter.value = "";
        filterNow();
      } else if (typed !== undefined) filterNow();
      tree.focus();
    }
  });
  quick.addEventListener("input", () => grid.filter(quick.value));
  quick.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Enter") {
      event.preventDefault();
      if (event.key === "Escape" && quick.value) {
        quick.value = "";
        grid.filter("");
      }
      grid.focus();
    }
  });
  record.addEventListener("click", () => grid.toggleRecord());
  byId("value-open").addEventListener("click", () => openValue(grid.cursorCell()));
  const closePreview = () => {
    preview.hide();
    grid.focus();
  };
  const preview = modal(doc, previewForm, closePreview);
  previewForm.addEventListener("submit", (event) => {
    event.preventDefault();
    preview.hide();
    act("submitChanges");
  });
  byId("preview-close").addEventListener("click", closePreview);
  for (const [area, node] of /** @type {const} */ ([
    ["explorer", byId("tree")],
    ["editor", editorEl],
    ["grid", byId("result")],
  ]))
    node.addEventListener("focusin", () => {
      byId("hints").textContent = hints(area);
    });
  tabsEl.addEventListener("click", (event) => {
    const tab = /** @type {HTMLElement | null} */ (
      /** @type {HTMLElement} */ (event.target).closest("[role=tab]")
    );
    const index = Number(tab?.dataset.index);
    if (!Number.isNaN(index)) act("tab", index);
  });

  /** The work area for a console, a table's view, a DDL view or a feature's panel. */
  const draw = (/** @type {Console | null} */ model, /** @type {Connection | null} */ conn) => {
    const previous = shown;
    shown = model;
    empty.hidden = model !== null;
    byId("actions").hidden = model === null;
    editorBox.hidden = model?.kind !== "console" && model?.kind !== "ddl";
    tableBar.hidden = model?.kind !== "table";
    byId("results").hidden = !model?.shown;
    panels.draw(model);
    bars.header(model, conn);
    // Another console's text, or this one's changed from outside (history); never under the person's typing.
    const typing = doc.activeElement === editorEl && previous?.id === model?.id;
    if (model && conn && (model.kind === "console" || model.kind === "ddl") && !typing)
      editor.show(model.text, engineOf(conn.engine).dialect, model.kind === "ddl", model.id);
    if (model?.kind === "console" && model.execution) editor.ran(model.execution);
    if (model?.kind === "table" && model.table) {
      if (doc.activeElement !== where) where.value = model.table.where;
      if (doc.activeElement !== order) order.value = model.table.order;
      const { count, offset } = model.table;
      const set = model.shown?.tabs[0]?.set;
      const rows = set?.rows.length ?? 0;
      const from = rows ? offset + 1 : 0;
      const to = offset + rows;
      byId("page").textContent =
        count === null
          ? t("view.page", { from, to })
          : t("view.pageOf", { from, to, total: count });
      // Without a count, the end is known only where nothing came.
      if (set) turnable(tableBar, offset > 0, count === null ? rows > 0 : to < count);
    }
    const summary = byId("summary");
    const ran = model?.shown?.summary ?? "";
    // A result keeps its words, so it says them again when the language changes.
    const summed = again(ran) ?? ran;
    summary.textContent = model?.running ? t("view.running") : summed;
    summary.title = summary.textContent;
    if (!model?.shown) {
      bars.tabs(null);
      bars.toolbar(null);
      grid.render(null, true, { edit: null, server: false });
      charts.hide();
      drawn = "";
      return;
    }
    bars.tabs(model);
    bars.toolbar(model);
    const key = `${model.id}:${model.execution?.at ?? 0}:${model.tab}`;
    const fresh = key !== drawn;
    if (fresh && quick.value) quick.value = "";
    const page = model.kind === "table" ? model.table : null;
    const tab = model.shown.tabs[model.tab];
    // A read its cursor keeps, not fully held, sorts and filters on the server (PG-22).
    const held = tab?.set?.window && !whole(tab.set) ? tab.set.window : null;
    if (tab?.set?.window && !model.running)
      summary.textContent = `${summed} · ${rowsLine(tab.set)}`;
    // A Chart tab (chart/view.js) takes the result's box from the grid, and keeps it while shown.
    const charted = tab?.kind === "chart";
    if (!charted || !charts.showing(tab))
      grid.render(charted ? null : (tab ?? null), fresh, {
        edit: model.edit,
        server: Boolean(page ?? held),
        ordered: Boolean(page?.order),
        // A table view's columns are the table's (kept across restarts), a result's its own.
        key: page ? `table:${model.connection}:${page.schema}.${page.name}` : `result:${key}`,
        sort: page?.sort ?? held?.sort ?? [],
        filters: page?.filters ?? held?.filters ?? [],
      });
    if (charted) charts.show(byId("result"), tab);
    else charts.hide();
    drawn = key;
    if (fresh) record.setAttribute("aria-pressed", String(grid.recording()));
    // What a session heard is no table's rows: nothing to edit (PG-25).
    const rows = tab?.set && tab.kind !== "notifications";
    if (rows && !model.edit && asked !== key && model.kind !== "ddl" && !model.running) {
      asked = key;
      act("canEdit");
    }
  };

  return {
    explorer: (rows) => {
      tree.render(rows);
      editor.recheck();
    },
    console: draw,
    closed(id) {
      panels.closed(id);
      editor.closed(id);
      grid.closed();
      chartClient(options.startWorker).release();
    },
    form: forms.form,
    password: forms.password,
    dialog: (type, model) => dialogs.show(type, model),
    say,
    busy(running) {
      byId("busy").hidden = running === 0;
    },
    reading(reads) {
      const bar = byId("reading");
      if (bar) bar.hidden = reads === 0;
    },
    copying(bar) {
      const el = byId("copying");
      if (!el) return;
      el.hidden = !bar;
      if (!bar) return;
      el.setAttribute("label", bar.label);
      el.setAttribute("detail", bar.detail);
      if (bar.max) el.setAttribute("max", String(bar.max));
      if (bar.value !== undefined) el.setAttribute("value", String(bar.value));
      else el.removeAttribute("value");
    },
    editor: () => ({
      text: editorEl.value,
      start: editorEl.selectionStart,
      end: editorEl.selectionEnd,
    }),
    select(start, end) {
      editorEl.focus();
      editorEl.setSelectionRange(start, end);
    },
    replace: (start, end, text) => editor.replace(start, end, text),
    insert(text) {
      const at = editorEl.selectionEnd;
      const before = editorEl.value.slice(0, at);
      const glue = before === "" || before.endsWith("\n") ? "" : "\n";
      editorEl.setRangeText(`${glue}${text}`, at, at, "end");
      editorEl.focus();
      editor.repaint();
      act("edited", editorEl.value);
    },
    copy,
    preview(sql) {
      byId("preview-sql").textContent = sql;
      preview.show();
      byId("preview-sql").focus();
    },
    importer: (model) => imports.render(model),
    /** The explorer's row an element is in, for what it drags (view-dnd.js). */
    nodeAt: (/** @type {unknown} */ target) => tree.nodeAt(target),
    focus(where_) {
      if (where_ === "explorer") tree.focus();
      else if (where_ === "grid") grid.focus();
      else if (!editorBox.hidden) editorEl.focus();
    },
    selection: () => {
      const picked = grid.selection();
      return picked && Object.assign(picked, { tab: shown?.tab ?? 0 });
    },
    /** An operation of the grid on screen by name, for the grid's commands (features/grid/). */
    grid: (op, args) => grid.command(op, args),
    cell: () => grid.cursorCell(),
    /** The SQL problems of the console on screen: list them, or go to the next or previous. */
    problems: (/** @type {"list" | "next" | "previous"} */ what) => editor.problems(what),
    /** The signature help and `*` written out in the console on screen (features/completion/). */
    signatures: () => editor.signatures(),
    expandStar: () => editor.expandStar(),
    /** From the name at the caret to its definition, card or usages (features/navigate/). */
    navigate: (/** @type {"definition" | "card" | "usages"} */ what) => editor.navigate(what),
  };
}
