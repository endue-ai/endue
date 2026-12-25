// The DOM for the sheets app: the file's name and format, its edit tier and unsaved mark, the
// formula bar (which edits a CSV or TSV cell, editor.js), find, the grid with its sheet tabs, the
// details view, the shortcut card, and the status line with the selection's count, sum and
// average. Keys are the app's own only where the desk leaves them free (Mod+F, Mod+G, Mod+=,
// Mod+-, Mod+0, the grid's arrows, F2 and typing); every other chord reaches the desk.
import { showError, showStatus } from "@endue-ai/ui";
import { createEditor } from "./editor.js";
import { createEmpty } from "./empty.js";
import { findAll, MATCH_LIMIT, nextMatch } from "./find.js";
import { createGrid } from "./grid.js";
import { addressOf } from "./model.js";
import * as words from "./say.js";
import { createStats } from "./stats.js";

/**
 * @typedef {import("./sheets.js").Shown} Shown
 * @typedef {import("./grid.js").Place} Place
 * @typedef {import("./find.js").Matches} Matches
 * @typedef {{ sheet: number, places: Map<number, Place> }} Kept
 */

/**
 * @param {Document} doc
 * @param {{ edit(r: number, c: number, text: string): boolean, refused?(buffer: string, r: number, c: number): void } | undefined} actions
 *   what an edit asks of the file on screen, and an edit begun where it cannot be made (sheets.js)
 * @param {import("@endue-ai/app-sdk").AppMessages} messages the page's words, in the desk's language
 */
export function createView(doc, actions = { edit: () => false }, messages) {
  const { t } = messages;
  /** A sum or an average without the float noise of adding many decimals: 15 digits at most. */
  const number = (/** @type {number} */ n) =>
    Number(n.toPrecision(15)).toLocaleString(messages.language(), { maximumFractionDigits: 6 });
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const [name, detail, formula, address, content] = [
    "book-name",
    "book-detail",
    "formula",
    "cell-address",
    "cell-content",
  ].map(byId);
  const [findForm, findText, findCount, sheetArea, tabs] = [
    "find",
    "find-text",
    "find-count",
    "sheet",
    "tabs",
  ].map(byId);
  const [details, link, status, stats, mark] = [
    "details",
    "link",
    "status",
    "stats",
    "book-mark",
  ].map(byId);
  /** `<desk-edit-tier>` of @endue-ai/ui: main.js defines it; here it only gets attributes. */
  const tier = /** @type {HTMLElement} */ (doc.querySelector("desk-edit-tier"));
  const root = byId("grid");
  const empty = createEmpty(doc);
  const progress = /** @type {import("@endue-ai/ui").DeskProgress | null} */ (
    doc.querySelector("desk-progress")
  );
  let cancel = () => {};
  progress?.addEventListener("desk-cancel", () => cancel());
  const input = /** @type {HTMLInputElement} */ (findText);

  /** @type {Shown | null} */
  let shown = null;
  let current = 0;
  /** What each open file looked like when it was left: the sheet, and per sheet the selection. */
  /** @type {Map<string, Kept>} */
  const kept = new Map();
  /** The sheet the file on screen was left on, while it has not arrived (a workbook parsing). */
  /** @type {number | undefined} */
  let wanted;
  /** @type {{ query: string, sheet: unknown, matches: Matches } | undefined} */
  let found;

  const book = () => (shown?.book.kind === "sheets" ? shown.book : undefined);
  const sheet = () => book()?.sheets[current];

  const sums = createStats((n) => {
    stats.textContent = n
      ? t("stats.summary", {
          ...{ count: number(n.count), sum: number(n.sum) },
          average: number(n.average),
        })
      : "";
  });
  const update = () => {
    const s = sheet();
    const selection = grid.selection();
    if (!s || !selection) return;
    const { r, c } = selection.active();
    address.textContent = addressOf(r, c);
    editor.show(s.input(r, c));
    sums.count(selection.stats());
  };
  const grid = createGrid(
    doc,
    {
      root,
      scroller: byId("grid-scroll"),
      sizer: byId("grid-size"),
      layer: byId("grid-layer"),
    },
    { changed: update },
  );
  words.fill(doc, t);
  messages.onChange(() => words.fill(doc, t));
  const editor = createEditor(
    { root, scroller: byId("grid-scroll"), bar: /** @type {HTMLInputElement} */ (content) },
    {
      active: () => grid.selection()?.active(),
      editable: (r, c) => shown?.editable?.(r, c) ?? false,
      text: (r, c) => sheet()?.input(r, c) ?? "",
      commit: (r, c, text) => actions.edit(r, c, text),
      refused: (r, c) => {
        if (shown) actions.refused?.(shown.buffer, r, c);
      },
      move(dr, dc) {
        const s = sheet();
        const at = grid.selection()?.active();
        if (!s || !at) return;
        const clamp = (/** @type {number} */ n, /** @type {number} */ max) =>
          Math.min(max - 1, Math.max(0, n));
        grid.go(clamp(at.r + dr, s.rows), clamp(at.c + dc, s.cols));
      },
    },
  );

  // A copy event can target the document even while the grid has focus.
  doc.addEventListener("copy", (event) => {
    const s = sheet();
    const selection = grid.selection();
    if (!root.contains(doc.activeElement) || !s || !selection || !event.clipboardData) return;
    const { s: start, e: end } = selection.range();
    const lines = [];
    for (let r = start.r; r <= end.r; r++) {
      const cells = [];
      for (let c = start.c; c <= end.c; c++) {
        const text = s.text(r, c);
        cells.push(/[\t\r\n"]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text);
      }
      lines.push(cells.join("\t"));
    }
    event.clipboardData.setData("text/plain", lines.join("\n"));
    event.preventDefault();
  });

  /** Remember where the person was on the sheet on screen. */
  const keep = () => {
    if (!shown || !book()) return;
    const place = grid.place();
    const entry = kept.get(shown.buffer) ?? { sheet: current, places: new Map() };
    entry.sheet = wanted ?? current;
    if (place) entry.places.set(current, place);
    kept.set(shown.buffer, entry);
  };

  const showSheet = (/** @type {number} */ index, focusTab = false) => {
    const all = book()?.sheets ?? [];
    current = Math.min(Math.max(0, index), all.length - 1);
    const buttons = [...tabs.querySelectorAll('[role="tab"]')];
    buttons.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === current));
      tab.setAttribute("tabindex", i === current ? "0" : "-1");
    });
    if (focusTab) /** @type {HTMLElement | undefined} */ (buttons[current])?.focus();
    const s = all[current];
    if (!s) return;
    grid.show(s, shown ? kept.get(shown.buffer)?.places.get(current) : undefined);
    found = undefined;
    findCount.textContent = "";
  };
  const chooseSheet = (/** @type {number} */ index, focusTab = false) => {
    wanted = undefined;
    keep();
    showSheet(index, focusTab);
  };

  const renderTabs = (/** @type {string[]} */ names) => {
    tabs.replaceChildren(
      ...names.map((label, i) => {
        const tab = doc.createElement("button");
        tab.type = "button";
        tab.className = "desk-tab";
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", "grid");
        tab.textContent = label;
        tab.addEventListener("click", () => chooseSheet(i));
        return tab;
      }),
    );
    tabs.hidden = names.length === 0;
    tabs.toggleAttribute("data-single", names.length === 1);
  };
  tabs.addEventListener("keydown", (event) => {
    const count = book()?.sheets.length ?? 0;
    const to = /** @type {Record<string, number>} */ ({
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: count - 1,
    })[event.key];
    if (to === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    chooseSheet((to + count) % count, true);
  });

  /** Find the next (or previous) match of the words in the find field. */
  const next = (back = false) => {
    const s = sheet();
    const selection = grid.selection();
    const query = input.value;
    if (!s || !selection || !query) return;
    if (found?.query !== query || found.sheet !== s) {
      const { rows, cols } = grid.axes();
      found = { query, sheet: s, matches: findAll(s, rows, cols, query) };
    }
    const { matches } = found;
    const { r, c } = selection.active();
    const at = nextMatch(matches, r, c, back);
    if (at < 0) {
      findCount.textContent = t("find.none");
      return;
    }
    grid.go(matches.rows[at] ?? 0, matches.cols[at] ?? 0);
    const total = matches.capped ? `${number(MATCH_LIMIT)}+` : number(matches.length);
    findCount.textContent = t("find.at", { at: number(at + 1), total });
    return addressOf(matches.rows[at] ?? 0, matches.cols[at] ?? 0);
  };
  const openFind = () => {
    if (!book()) return;
    findForm.hidden = false;
    input.focus();
    input.select();
  };
  const closeFind = () => {
    findForm.hidden = true;
    findCount.textContent = "";
    root.focus();
  };
  findForm.addEventListener("submit", (event) => event.preventDefault());
  input.addEventListener("input", () => {
    found = undefined;
    findCount.textContent = "";
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      next(event.shiftKey);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeFind();
    }
  });
  byId("find-next").addEventListener("click", () => next(false));
  byId("find-previous").addEventListener("click", () => next(true));
  byId("find-close").addEventListener("click", closeFind);

  doc.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || !book()) return;
    const key = event.key.toLowerCase();
    if (key === "f" && !event.shiftKey) openFind();
    else if (key === "g") {
      if (!input.value) openFind();
      else next(event.shiftKey);
    } else if (key === "=" || key === "+" || key === "-" || key === "0") {
      const zoom = grid.zoom(key === "0" ? 0 : key === "-" ? -1 : 1);
      showStatus(status, t("zoom", { percent: Math.round(zoom * 100) }));
    } else return;
    event.preventDefault();
  });

  return {
    select(/** @type {number} */ index, /** @type {import("./agent.js").Range} */ span) {
      if (index !== current) chooseSheet(index);
      grid.select(span);
    },
    find(/** @type {string} */ text) {
      findForm.hidden = false;
      input.value = text;
      return next();
    },
    /** Where cells of sheet `index` lie on the page, while it is the sheet on screen (ADR 0760). */
    cells: (/** @type {number} */ index, /** @type {import("./agent.js").Range} */ range) =>
      index === current ? grid.boxOf(range) : undefined,
    /** @param {import("./sheets.js").Progress | null} value */
    progress(value) {
      if (!progress) return;
      progress.hidden = value === null;
      if (!value) {
        cancel = () => {};
        return;
      }
      progress.label = value.label;
      progress.value = value.value;
      progress.max = value.max;
      progress.detail = value.detail;
      progress.cancelable = true;
      cancel = value.cancel;
    },
    /** @param {Shown | null} model */
    show(model) {
      keep();
      const same = model !== null && shown?.buffer === model.buffer;
      if (!same) editor.reset();
      if (!same) wanted = model ? kept.get(model.buffer)?.sheet : undefined;
      shown = model;
      const kind = model?.book.kind;
      name.textContent = model ? model.name : t("book.none");
      detail.textContent = !model
        ? ""
        : model.book.kind === "sheets"
          ? words.detailText(t, model.book)
          : words.formatText(t, model.book.format);
      // Cut to one line by the header: the whole name and format on hover.
      name.title = model ? model.name : "";
      detail.title = detail.textContent;
      formula.hidden = kind !== "sheets";
      sheetArea.hidden = kind !== "sheets";
      tier.hidden = kind !== "sheets" || !model?.tier;
      if (model?.tier) {
        const tierText = words.tierWords(t, model.name, model.tier);
        tier.setAttribute("tier", model.tier.tier);
        tier.setAttribute("format", model.tier.format);
        tier.setAttribute("label", tierText.label);
        tier.setAttribute("detail", tierText.detail);
      }
      mark.hidden = !model?.modified;
      root.setAttribute("aria-readonly", String(!model?.editable));
      details.hidden = kind !== "details";
      link.hidden = kind !== "link";
      empty.show(!model);
      if (kind !== "sheets") {
        findForm.hidden = true;
        sums.clear();
        grid.clear();
      }
      if (model?.book.kind === "details") {
        showError(byId("details-reason"), words.detailsPanel(t, model.book));
        byId("details-name").textContent = model.name;
        byId("details-size").textContent = words.sizeText(t, messages.language(), model.size);
        byId("details-format").textContent = t("details.formatLine", {
          detected: words.detectedText(t, model.book.detected),
          format: words.formatText(t, model.book.format),
        });
      } else if (model?.book.kind === "link") {
        byId("link-url").textContent = model.book.url;
      } else if (model?.book.kind === "sheets") {
        renderTabs(model.book.sheets.map((s) => s.name));
        const arrived = wanted !== undefined && wanted < model.book.sheets.length;
        showSheet(arrived ? /** @type {number} */ (wanted) : same ? current : (wanted ?? 0));
        if (arrived) wanted = undefined;
      }
    },

    /** @param {import("@endue-ai/ui").Status} said */
    status(said) {
      showStatus(status, said);
    },

    /** Commit the edit in progress in the formula bar, if any: a save takes it. */
    commit() {
      editor.commit();
    },

    /**
     * Where the person was in an open file: the sheet, the selection and scroll on each sheet
     * looked at, and the zoom. What a sleep keeps (keep.js).
     * @param {string} buffer
     * @returns {import("./keep.js").Where | undefined}
     */
    where(buffer) {
      if (shown?.buffer === buffer) keep();
      const entry = kept.get(buffer);
      return entry && { sheet: entry.sheet, places: [...entry.places], zoom: grid.level() };
    },

    /**
     * A file that slept comes back where it was: given before it is shown again.
     * @param {string} buffer
     * @param {Partial<import("./keep.js").Where>} where its zoom only for the file that was on screen
     */
    restore(buffer, { sheet, places, zoom }) {
      if (sheet !== undefined) kept.set(buffer, { sheet, places: new Map(places) });
      if (zoom !== undefined) grid.zoomTo(zoom);
    },

    focus() {
      const kind = shown?.book.kind;
      if (kind === "sheets") root.focus();
      else if (kind === "details") details.focus();
      else if (kind === "link") link.focus();
      else empty.focus();
    },
  };
}
