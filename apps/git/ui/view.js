// The DOM of the Git surface: the header (repository and head), one tree of rows for the view on
// screen (status, log or diff) with a cursor the arrow keys move, folding, single-letter keys, the
// commit editor, a hint line and a status live region. Chords with Mod are never prevented, so the
// desk's keymap gets them; only Mod+Enter in the editor is taken.

import { showStatus } from "@endue-ai/ui";
import { actionFor, pressOf } from "./keys.js";
import { renderDiff } from "./view-diff.js";
import { renderLog } from "./view-log.js";
import { renderStatus } from "./view-status.js";

/**
 * @typedef {import("./git.js").View} View
 * @typedef {import("./git.js").Header} Header
 * @typedef {import("./git.js").StatusView} StatusView
 * @typedef {import("./git.js").LogView} LogView
 * @typedef {import("./git.js").DiffView} DiffView
 * @typedef {import("./actions.js").CommitEditor} CommitEditor
 * @typedef {import("./actions.js").Item} Item
 * @typedef {import("./keys.js").ViewName} ViewName
 * @typedef {import("./dom.js").RowSpec} RowSpec
 * @typedef {(action: string, ...args: unknown[]) => unknown} Act
 */

const MOVES = new Set(["next", "previous", "first", "last"]);

/**
 * @param {Document} doc
 * @param {Act} act Runs one of the controller's actions by name.
 * @param {import("@endue-ai/app-sdk").AppMessages} messages The page draws again when the language changes.
 * @returns {View}
 */
export function createView(doc, act, messages) {
  const { t } = messages;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const repoEl = byId("repo");
  const branchEl = byId("branch");
  const upstreamEl = byId("upstream");
  const countsEl = byId("counts");
  const busyEl = byId("busy");
  const tree = byId("view");
  const form = /** @type {HTMLFormElement} */ (byId("commit"));
  const summary = byId("commit-summary");
  const message = /** @type {HTMLTextAreaElement} */ (byId("commit-message"));
  const amend = /** @type {HTMLInputElement} */ (byId("commit-amend"));
  const signOff = /** @type {HTMLInputElement} */ (byId("commit-signoff"));
  const hintsEl = byId("hints");
  const statusEl = byId("status");

  /** @type {ViewName} */
  let current = "status";
  /** @type {{ status: StatusView | null, log: LogView | null, diff: DiffView | null }} */
  const models = { status: null, log: null, diff: null };
  /** @type {RowSpec[]} */
  let rows = [];
  let cursor = 0;
  /** What the cursor was on, so a re-render keeps it there. */
  let cursorKey = "";
  /**
   * Each view's own cursor while another is on screen: coming back finds it where it was; a log or
   * a diff loaded meanwhile is a new one and starts on its first row.
   * @type {Record<"status" | "log" | "diff", { at: number, key: string }>}
   */
  const places = { status: { at: 0, key: "" }, log: { at: 0, key: "" }, diff: { at: 0, key: "" } };
  const listOf = (/** @type {ViewName} */ name) => (name === "commit" ? "status" : name);
  const folded = new Set();
  /** The diff row `v` marked: lines from it to the cursor, inside one hunk, are the selection. */
  let mark = -1;

  const keyOf = (/** @type {RowSpec | undefined} */ spec) =>
    spec?.fold ?? spec?.activate ?? (spec?.item ? JSON.stringify(spec.item) : "");

  const render = () => {
    const hadFocus = tree.contains(doc.activeElement);
    const shown = listOf(current);
    const model = models[shown];
    if (shown === "status")
      rows = model ? renderStatus(doc, /** @type {StatusView} */ (model), folded, t) : [];
    else if (shown === "log") rows = model ? renderLog(doc, /** @type {LogView} */ (model), t) : [];
    else rows = model ? renderDiff(doc, /** @type {DiffView} */ (model), folded, t) : [];
    const found = rows.findIndex((spec) => keyOf(spec) === cursorKey && cursorKey !== "");
    cursor = found >= 0 ? found : Math.min(cursor, Math.max(0, rows.length - 1));
    rows.forEach((spec, index) => {
      spec.el.setAttribute("role", "treeitem");
      spec.el.setAttribute("aria-level", String(spec.level));
      // A diff's lines keep the whole width: they are the file's own text.
      const depth = spec.item?.kind === "line" ? 0 : spec.level - 1;
      spec.el.style.setProperty("--desk-depth", String(depth));
      if (spec.fold) spec.el.setAttribute("aria-expanded", String(!folded.has(spec.fold)));
      spec.el.dataset.index = String(index);
      spec.el.tabIndex = index === cursor ? 0 : -1;
      spec.el.setAttribute("aria-selected", String(index === cursor));
    });
    tree.replaceChildren(...rows.map((spec) => spec.el));
    tree.setAttribute("aria-label", t(`tree.${shown}`));
    if (hadFocus) rows[cursor]?.el.focus();
    if (mark >= rows.length) mark = -1;
    paintMark();
  };

  /** The marked lines as one item, or undefined when the cursor left the mark's hunk. */
  const marked = () => {
    const [from, to] = [rows[mark]?.item, rows[cursor]?.item];
    if (from?.kind !== "line" || to?.kind !== "line") return undefined;
    if (from.path !== to.path || from.index !== to.index) return undefined;
    const [a, b] = [Math.min(from.line, to.line), Math.max(from.line, to.line)];
    return { kind: /** @type {const} */ ("lines"), path: to.path, index: to.index, from: a, to: b };
  };
  const paintMark = () => {
    const range = mark >= 0 ? marked() : undefined;
    for (const spec of rows) {
      const item = spec.item;
      const on =
        range &&
        item?.kind === "line" &&
        item.path === range.path &&
        item.index === range.index &&
        item.line >= range.from &&
        item.line <= range.to;
      spec.el.classList.toggle("marked", on === true);
    }
  };
  /** `v`: mark the line under the cursor, or drop the mark; Escape drops it. */
  const toggleMark = (/** @type {boolean} */ on) => {
    mark = on && mark < 0 && rows[cursor]?.item?.kind === "line" ? cursor : -1;
    paintMark();
  };

  const moveTo = (/** @type {number} */ index) => {
    if (rows.length === 0) return;
    const next = Math.max(0, Math.min(rows.length - 1, index));
    rows[cursor]?.el.setAttribute("aria-selected", "false");
    if (rows[cursor]) rows[cursor].el.tabIndex = -1;
    cursor = next;
    const spec = rows[cursor];
    if (!spec) return;
    cursorKey = keyOf(spec);
    spec.el.tabIndex = 0;
    spec.el.setAttribute("aria-selected", "true");
    spec.el.focus();
    spec.el.scrollIntoView({ block: "nearest" });
    if (mark >= 0) paintMark();
  };

  const move = (/** @type {string} */ action) => {
    if (action === "next") moveTo(cursor + 1);
    else if (action === "previous") moveTo(cursor - 1);
    else if (action === "first") moveTo(0);
    else moveTo(rows.length - 1);
  };

  /** Fold the row under the cursor, or the section or file it belongs to. */
  const fold = () => {
    let at = cursor;
    while (at >= 0 && !rows[at]?.fold) at--;
    const key = rows[at]?.fold;
    if (!key) return;
    if (folded.has(key)) folded.delete(key);
    else folded.add(key);
    cursorKey = key;
    render();
    moveTo(cursor);
  };

  /** `?`: the hint line shows every key of the view, wrapped, until `?` again. */
  const toggleKeys = () => {
    if ("open" in hintsEl.dataset) delete hintsEl.dataset.open;
    else hintsEl.dataset.open = "";
  };
  /** The hint line, one unbreakable span per key, so an open list wraps between keys. */
  const setHints = (/** @type {string} */ hints) => {
    const parts = hints === "" ? [] : hints.split(" · ");
    hintsEl.replaceChildren(
      ...parts.flatMap((part, index) => [
        ...(index > 0 ? [" · "] : []),
        Object.assign(doc.createElement("span"), { className: "binding", textContent: part }),
      ]),
    );
  };

  tree.addEventListener("keydown", (event) => {
    if (current === "commit") return;
    const action = actionFor(current, pressOf(event));
    // Escape without a mark is the desk's.
    if (!action || (action === "unmark" && mark < 0)) return;
    event.preventDefault();
    if (MOVES.has(action)) move(action);
    else if (action === "fold") fold();
    else if (action === "help") toggleKeys();
    else if (action === "mark" || action === "unmark") toggleMark(action === "mark");
    else if (current === "log" && action === "diff" && rows[cursor]?.activate)
      void act(rows[cursor].activate);
    else if (current === "log" && action === "diff" && !rows[cursor]?.item) return;
    else void act(action);
  });
  tree.addEventListener("click", (event) => {
    const target = /** @type {HTMLElement | null} */ (event.target);
    const rowEl = target?.closest("[role=treeitem]");
    const index = Number(/** @type {HTMLElement | null} */ (rowEl)?.dataset.index);
    if (Number.isNaN(index)) return;
    moveTo(index);
    if (rows[index]?.fold && target?.classList.contains("desk-tree-twisty")) fold();
    else if (rows[index]?.activate) void act(rows[index].activate);
  });
  tree.addEventListener("dblclick", (event) => {
    const target = /** @type {HTMLElement | null} */ (event.target);
    const rowEl = target?.closest("[role=treeitem]");
    const index = Number(/** @type {HTMLElement | null} */ (rowEl)?.dataset.index);
    if (Number.isNaN(index)) return;
    moveTo(index);
    if (rows[cursor]?.activate) {
      void act(rows[cursor].activate);
      return;
    }
    const item = rows[cursor]?.item;
    if (item?.kind === "commit") void act("diff");
    else if (item?.kind === "file" || item?.kind === "line") void act("visit");
  });

  message.addEventListener("keydown", (event) => {
    const action = actionFor("commit", pressOf(event));
    if (!action) return;
    event.preventDefault();
    if (action === "submitCommit")
      void act("submitCommit", message.value, { amend: amend.checked, signOff: signOff.checked });
    else void act("cancelCommit");
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  // The header's button opens Git Studio.
  byId("pair").addEventListener("click", () => void act("openStudio"));

  /** @type {Parameters<View["header"]>[0] | undefined} */
  let head;
  /** @type {Parameters<View["commit"]>[0]} */
  let editing = null;
  const paintHeader = () => {
    repoEl.textContent = head?.repo ? head.repo.name : t("repo.none");
    repoEl.title = head?.repo?.root ?? "";
    branchEl.textContent =
      head?.branch ?? (head?.oid ? t("detached", { oid: head.oid.slice(0, 7) }) : "");
    upstreamEl.textContent = head?.upstream ? `→ ${head.upstream}` : "";
    const counts = [head?.ahead ? `↑${head.ahead}` : "", head?.behind ? `↓${head.behind}` : ""];
    countsEl.textContent = counts.filter(Boolean).join(" ");
  };
  const paintSummary = () => {
    if (editing)
      summary.textContent = editing.amend
        ? t("commit.amending")
        : t("commit.staged", { count: editing.staged });
  };
  /** The page's own words, in the markup: `data-t` text, `data-label` aria-label, `data-example` placeholder. */
  const label = () => {
    for (const el of doc.querySelectorAll("[data-t]"))
      el.textContent = t(/** @type {HTMLElement} */ (el).dataset.t ?? "");
    for (const el of doc.querySelectorAll("[data-label]"))
      el.setAttribute("aria-label", t(/** @type {HTMLElement} */ (el).dataset.label ?? ""));
    for (const el of doc.querySelectorAll("[data-example]"))
      el.setAttribute("placeholder", t(/** @type {HTMLElement} */ (el).dataset.example ?? ""));
    doc.title = t("title");
  };
  label();
  paintHeader();
  messages.onChange(() => {
    label();
    paintHeader();
    paintSummary();
    render();
  });

  return {
    header(header) {
      head = header;
      paintHeader();
    },
    show(name, hints) {
      const [from, to] = [listOf(current), listOf(name)];
      if (from !== to) {
        places[from] = { at: cursor, key: cursorKey };
        ({ at: cursor, key: cursorKey } = places[to]);
      }
      current = name;
      setHints(hints);
      const editing = name === "commit";
      form.hidden = !editing;
      tree.hidden = editing;
      if (!editing) render();
    },
    status(model) {
      models.status = model;
      if (current === "status") render();
    },
    log(model) {
      models.log = model;
      if (current === "log") render();
      else places.log = { at: 0, key: "" };
    },
    diff(model) {
      models.diff = model;
      mark = -1;
      if (current === "diff") render();
      else places.diff = { at: 0, key: "" };
    },
    commit(editor) {
      editing = editor;
      if (!editor) return;
      message.value = editor.message;
      amend.checked = editor.amend;
      signOff.checked = editor.signOff;
      paintSummary();
    },
    say(said) {
      showStatus(statusEl, said);
    },
    busy(running) {
      busyEl.hidden = running === 0;
    },
    focus() {
      if (current === "commit") message.focus();
      else if (rows[cursor]) rows[cursor]?.el.focus();
      else tree.focus();
    },
    selection() {
      return (mark >= 0 ? marked() : undefined) ?? rows[cursor]?.item;
    },
  };
}
