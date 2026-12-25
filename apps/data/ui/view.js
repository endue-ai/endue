// The DOM of the data app: the file's name and edit tier, the tree and the raw view side by side
// or one at a time, search (find.js), the selected node's pointer and path, the reveal button for
// one masked value, a value's editor in its row (edit/field.js), the problems panel, a details view
// for files it cannot show, and a status live region. Each open file keeps which nodes are open; a
// revealed value is masked again on every show. The desk's chords (Mod+S, Mod+O, Mod+W, Mod+K) are
// never prevented. A change of the desk's language writes its words again and leaves the rest.

import { showError, showStatus } from "@endue-ai/ui";
import { createEditField, showTier } from "./edit/field.js";
import { createEmpty } from "./empty.js";
import { createFind } from "./find.js";
import { createPanel } from "./panel.js";
import { createPanes } from "./panes.js";
import { createPlaces, firstMode } from "./places.js";
import { CHECKED } from "./schemas.js";
import { isMasked, maskRanges } from "./secrets.js";
import { statusOf } from "./telling.js";
import { childrenOf, pathOf, pointerOf, resolve } from "./tree.js";
import { formatName, label, number, size, t, wording } from "./words.js";

/**
 * @typedef {import("./data.js").Shown} Shown
 * @typedef {import("./data.js").SchemaState} SchemaState
 * @typedef {import("./tree-view.js").Row} Row
 * @typedef {import("./tree-view.js").TreeState} TreeState
 * @typedef {{ validateWith(): unknown, cancel?(): unknown, begin?(path: number[]): Promise<string>,
 *   edit?(path: number[], text: string): unknown }} Actions
 * @typedef {"tree" | "raw" | "both"} Mode
 * @typedef {import("./said.js").Said} Said
 */

const PHASES = { reading: "progress.reading", parsing: "progress.parsing" };

/**
 * @param {Document} doc
 * @param {Actions} actions
 */
export function createView(doc, actions) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const $ = {
    name: byId("name"),
    path: byId("path"),
    tier: byId("tier"),
    note: byId("note"),
    panes: byId("panes"),
    treePane: byId("tree-pane"),
    rawPane: byId("raw-pane"),
    tree: byId("tree"),
    raw: byId("raw"),
    details: byId("details"),
    progress: byId("progress"),
    where: byId("where"),
    pointer: byId("pointer"),
    dotted: byId("dotted"),
    reveal: /** @type {HTMLButtonElement} */ (byId("reveal")),
    status: byId("status"),
    toolbar: byId("toolbar"),
    validate: byId("validate"),
  };
  /** @type {Record<Mode, HTMLElement>} */
  const modes = { tree: byId("mode-tree"), raw: byId("mode-raw"), both: byId("mode-both") };

  const empty = createEmpty(doc);
  /** @type {Shown | null} */
  let model = null;
  let maskKeys = true;
  /** The one revealed row's key. @type {string | null} */
  let revealed = null;
  /** Per buffer: which nodes are open and which is selected, and the mode. */
  /** @type {Map<string, TreeState & { mode: Mode }>} */
  const states = new Map();
  /** The status line and the progress, as last said. @type {Said | Error} */
  let status = {};
  /** @type {{ phase: "reading" | "parsing", done: number, total: number } | null} */
  let progress = null;

  const say = (/** @type {Said | Error} */ what) => {
    status = what;
    showStatus($.status, statusOf(what));
  };
  const failure = (error) => {
    if (error.name !== "AbortError") say(error);
  };
  const safely = (action) => {
    try {
      return Promise.resolve(action()).catch(failure);
    } catch (error) {
      failure(error);
    }
  };
  const docOf = () => model?.opened.doc;

  /** The raw view's dots: every masked range, but the revealed node's. */
  const hiddenRanges = () => {
    const data = docOf();
    if (!data) return [];
    const ranges = maskRanges(data, maskKeys);
    const row = revealed === null ? undefined : tree.selected();
    const node = row?.key === revealed ? row?.chain?.at(-1) : undefined;
    if (!node || node.from === undefined || node.to === undefined) return ranges;
    const [from, to] = [node.from, node.to];
    /** @type {Array<[number, number]>} */
    const out = [];
    for (const [a, b] of ranges) {
      if (b <= from || a >= to) out.push([a, b]);
      else {
        if (a < from) out.push([a, from]);
        if (b > to) out.push([to, b]);
      }
    }
    return out;
  };

  /** Why the file shows only its details; what a program said of it is behind Details. */
  const writeReason = (/** @type {Said | undefined} */ reason) => {
    const raw = reason?.params?.error;
    const why = { title: t("details.title"), cause: wording(reason ?? "") };
    showError(
      byId("details-reason"),
      reason && { ...why, tone: "warning", ...(raw && !raw.id ? { details: raw.message } : {}) },
    );
  };

  /** The words on the page that the file shown and the selected row decide. */
  const write = () => {
    const opened = model?.opened;
    $.name.textContent = model ? model.name : t("empty.name");
    $.note.textContent = wording(opened?.note ?? "");
    showTier($.tier, model);
    $.tree.setAttribute("aria-label", model ? t("tree.of", { name: model.name }) : t("pane.tree"));
    $.raw.setAttribute("aria-label", model ? t("raw.of", { name: model.name }) : t("pane.raw"));
    byId("details-size").textContent = size(model?.size ?? 0);
    byId("details-format").textContent = formatName(opened?.label ?? "");
    writeReason(opened?.reason);
    $.pointer.dataset.root = $.dotted.dataset.root = t("where.none");
    const hide = revealed !== null && revealed === tree.selected()?.key;
    $.reveal.textContent = t(hide ? "reveal.hide" : "reveal.value");
  };

  /** The pointer, path and reveal button of the selected row; the raw view follows it. */
  const selectRow = (/** @type {Row} */ row) => {
    const node = row.chain?.at(-1) ?? row;
    const pointer = row.pointer ?? pointerOf(row.chain);
    $.pointer.textContent = pointer;
    $.dotted.textContent = row.dotted ?? pathOf(row.chain);
    $.where.dataset.root = pointer === "" ? "true" : "false";
    const masked = !row.group && (row.masked ?? isMasked(row.chain, maskKeys));
    $.reveal.hidden = !masked;
    $.reveal.textContent = t(revealed === row.key ? "reveal.hide" : "reveal.value");
    if (node && !row.group) raw.goTo(node.line, node.col);
  };

  const reveal = (/** @type {Row} */ row) => {
    revealed = revealed === row.key ? null : row.key;
    tree.mask(maskKeys, revealed);
    raw.mask(hiddenRanges());
    selectRow(row);
    say({ id: revealed ? "status.showing" : "status.hid", params: { label: row.label } });
  };

  const field = createEditField(doc, $.tree, {
    model: () => model,
    selected: () => tree.selected(),
    masked: (row) =>
      !row.group && (row.masked ?? isMasked(row.chain, maskKeys)) && revealed !== row.key,
    begin: async (path) => actions.begin?.(path) ?? "",
    commit: (path, text) => safely(() => actions.edit?.(path, text)),
    redraw: () => tree.mask(maskKeys, revealed),
    focus: () => tree.focus(),
    say,
  });
  const { tree, raw } = createPanes(doc, $, {
    select: selectRow,
    status: say,
    reveal,
    edit: (row) => field.edit(row),
    cell: (row, cell) => field.place(row, cell),
  });
  const panel = createPanel(doc, byId("problems"), {
    line: (line, col) => {
      if (stateOf()?.mode === "tree") setMode("both");
      raw.goTo(line, col);
    },
    node: (error) =>
      safely(async () => {
        if (model?.opened.remote) {
          const active = model;
          const path = await active.opened.remote.request("resolve", error);
          if (active !== model) return;
          if (path) await tree.reveal(path);
          return tree.focus();
        }
        const root = docOf()?.roots[error.root ?? 0];
        const chain = root ? resolve(root, error.pointer) : undefined;
        if (!chain) return;
        const path = [error.root ?? 0];
        for (let i = 1; i < chain.length; i++)
          path.push(
            childrenOf(/** @type {*} */ (chain[i - 1])).indexOf(/** @type {*} */ (chain[i])),
          );
        tree.reveal(path);
        tree.focus();
      }),
  });

  const stateOf = () => (model ? states.get(model.buffer) : undefined);
  const places = createPlaces(states, {
    shown: () => (model ? { buffer: model.buffer, remote: Boolean(model.opened.remote) } : null),
    selected: () => tree.selected(),
    reveal: (path) => tree.reveal(path),
  });

  const setMode = (/** @type {Mode} */ mode) => {
    const state = stateOf();
    const rawOnly = !docOf();
    const shown = rawOnly ? "raw" : mode;
    if (state) state.mode = shown;
    for (const [name, button] of Object.entries(modes)) {
      button.setAttribute("aria-pressed", String(name === shown));
      /** @type {HTMLButtonElement} */ (button).disabled = rawOnly && name !== "raw";
    }
    $.treePane.hidden = shown === "raw";
    $.rawPane.hidden = shown === "tree";
    $.panes.dataset.mode = shown;
  };

  const find = createFind(doc, {
    model: () => model,
    masked: (chain) => isMasked(chain, maskKeys),
    reveal: (path) => tree.reveal(path),
    focus: () => tree.focus(),
    safely,
  });

  for (const [name, button] of Object.entries(modes))
    button.addEventListener("click", () => setMode(/** @type {Mode} */ (name)));
  byId("expand-all").addEventListener("click", () => tree.expandAll());
  byId("collapse-all").addEventListener("click", () => tree.collapseAll());
  $.validate.addEventListener("click", () => safely(() => actions.validateWith()));
  $.reveal.addEventListener("click", () => {
    const row = tree.selected();
    if (row) reveal(row);
  });
  const showDetails = (/** @type {Shown} */ shown) => {
    $.panes.hidden = true;
    $.where.hidden = true;
    $.details.hidden = false;
    byId("details-name").textContent = shown.name;
    panel.show(null, null);
  };

  const showProgress = (/** @type {typeof progress} */ state) => {
    progress = state;
    $.progress.hidden = !state;
    if (!state) return;
    const { phase, done, total } = state;
    const params = { done: number(done), total: number(total) };
    $.progress.setAttribute("label", t(PHASES[phase], params));
    if (total > 0) $.progress.setAttribute("value", String(done / total));
    else $.progress.removeAttribute("value");
  };
  $.progress.addEventListener("desk-cancel", () => actions.cancel?.());
  label(doc);

  return {
    progress: showProgress,
    /** Write its words again, in the desk's language now. */
    relang() {
      label(doc);
      write();
      showProgress(progress);
      say(status);
      for (const part of [field, find, tree, raw, panel]) part.relang();
    },
    /** @param {Shown | null} next */
    show(next) {
      field.close();
      model = next;
      revealed = null;
      find.reset();
      $.path.textContent = next?.path ?? "";
      // A small window leaves the path out of its header: it is on the name, on hover.
      $.name.title = next?.path ?? "";
      write();
      $.toolbar.hidden = !next || next.opened.reason !== undefined;
      $.validate.hidden = !next || !CHECKED.has(next.opened.format) || !next.opened.doc;
      $.note.hidden = !next?.opened.note;
      $.details.hidden = true;
      empty.show(!next);
      if (!next) {
        tree.load(null, { expanded: new Set(), selected: null }, true);
        raw.load(null, [], []);
        $.panes.hidden = true;
        $.where.hidden = true;
        panel.show(null, null);
        return;
      }
      if (next.opened.reason !== undefined) return showDetails(next);
      maskKeys = next.maskKeys;
      const data = next.opened.doc ?? null;
      let state = states.get(next.buffer);
      if (!state || state.selected === null) {
        const open =
          (data?.roots.length ?? 0) <= 20 ? (data?.roots ?? []).map((_, i) => String(i)) : [];
        const mode = state?.mode ?? firstMode(doc.defaultView?.innerWidth ?? 1024);
        state = { expanded: new Set(open), selected: null, mode };
        states.set(next.buffer, state);
      }
      $.panes.hidden = false;
      $.where.hidden = !data;
      setMode(state.mode);
      // The worker must forget a previously revealed value before the raw viewport requests lines.
      if (next.opened.remote) tree.load(data, state, maskKeys, next.opened.remote);
      raw.load(next.opened, data ? maskRanges(data, maskKeys) : [], data?.errors ?? []);
      if (!next.opened.remote) tree.load(data, state, maskKeys);
      safely(() => places.shown(next.buffer, Boolean(next.opened.remote)));
      panel.show(next.opened, next.schema);
    },
    /** @param {string} buffer @param {SchemaState} state */
    schema(buffer, state) {
      if (!model || model.buffer !== buffer) return;
      model.schema = state;
      panel.schema(state);
    },
    /** @param {boolean} keys */
    mask(keys) {
      maskKeys = keys;
      revealed = null;
      if (!model) return;
      model.maskKeys = keys;
      tree.mask(keys, null);
      raw.mask(hiddenRanges());
      const row = tree.selected();
      if (row) selectRow(row);
    },
    status: say,
    where: places.where,
    restore: places.restore,
    focus() {
      if (!model) return empty.focus();
      if (!$.details.hidden) $.details.focus();
      else if (stateOf()?.mode === "raw") raw.focus();
      else tree.focus();
    },
  };
}
