// The knowledge base's page: a header (views, search, filters, sync, notes), the filters, the graph or
// a note with the days below, the selection's details, and the page that asks to connect before
// anything is read. Wide windows show filters | graph | details side by side; a narrow one (the
// desk first opens a window at 400×263) keeps the graph and shows the filters and the details over
// it, the filters when asked, the details while something is picked.

import { dot, el, fill } from "./dom.js";
import { AGENT_NAMES, AGENT_TOKENS, AGENTS } from "./kinds.js";
import { readable } from "./model.js";
import { drawDays, drawPanel } from "./panel.js";
import { drawRail } from "./rail.js";
import { language, t } from "./say.js";
import { createStage } from "./stage.js";

/**
 * @typedef {{ connect(): void, sync(): void, select(id: string | null): void, focus(name: string): void,
 *   mode(m: string): void, search(text: string): void, filter(name: string, value: any): void,
 *   writeNotes(): Promise<any>, openNote(id: string): Promise<void> }} Actions
 */

const MODES = ["graph", "local", "note"];

/** What the page says while there is nothing to draw, by status (ids of the catalog). */
const WORDS = {
  off: "empty.off",
  loading: "empty.loading",
  reading: "empty.reading",
  ready: "empty.ready",
};

/** Mount the page in `root`; `render` draws each screen the controller hands over. */
export function createView(/** @type {HTMLElement} */ root, /** @type {Actions} */ actions) {
  const tabs = MODES.map((mode) =>
    el("button", {
      type: "button",
      class: "desk-tab",
      role: "tab",
      dataset: { mode },
      onclick: () => actions.mode(mode),
    }),
  );
  const search = /** @type {HTMLInputElement} */ (
    el("input", {
      type: "search",
      class: "desk-field",
      id: "kb-search",
      autocomplete: "off",
    })
  );
  search.addEventListener("input", () => actions.search(search.value));
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && search.value.trim()) actions.focus(search.value.trim());
    if (event.key === "Escape") {
      search.value = "";
      actions.search("");
    }
  });
  // What the base holds or is doing: the line under the title, in the secondary text role.
  const chip = el("p", { class: "desk-header-desc count", role: "status" });
  const filters = el("button", {
    type: "button",
    class: "desk-btn desk-btn-quiet filters",
    "aria-expanded": "false",
    onclick: () => toggleFilters(),
  });
  const syncButton = el("button", {
    type: "button",
    class: "desk-btn desk-btn-quiet sync",
    onclick: () => actions.sync(),
  });
  const notesButton = el("button", {
    type: "button",
    class: "desk-btn desk-btn-quiet notes",
    onclick: () => void writeAll(),
  });
  const rail = el("aside", { class: "rail", id: "kb-filters" });
  const canvas = /** @type {HTMLCanvasElement} */ (el("canvas"));
  const legend = el("div", { class: "legend", "aria-hidden": "true" });
  const note = el("desk-markdown", { class: "note" });
  const noteBox = el("div", { class: "note-box", hidden: true }, note);
  const empty = el("div", { class: "empty", hidden: true });
  const days = el("div", { class: "days" });
  const panel = el("aside", { class: "panel", "aria-live": "polite" });
  const stage = createStage(canvas, {
    pick: (id) => actions.select(id),
    around: (id) => {
      actions.select(id);
      actions.mode("local");
    },
  });
  const page = el(
    "div",
    { class: "kb" },
    el(
      "header",
      { class: "desk-header top" },
      el("div", { class: "desk-header-text" }, el("h1", { class: "desk-header-title" }), chip),
      el(
        "div",
        { class: "desk-header-actions" },
        el("div", { class: "desk-tabs", role: "tablist" }, ...tabs),
        search,
        filters,
        syncButton,
        notesButton,
      ),
    ),
    el(
      "div",
      { class: "body" },
      rail,
      el(
        "main",
        { class: "center" },
        el("div", { class: "stage" }, canvas, legend, noteBox, empty),
        days,
      ),
      panel,
    ),
  );
  root.replaceChildren(page);
  /** @type {any} */
  let last;

  /** The page's own words, in the desk's language (the controls keep what the person typed). */
  function words() {
    const set = (/** @type {Element} */ node, /** @type {string[]} */ ...pairs) => {
      for (let i = 0; i < pairs.length; i += 2)
        node.setAttribute(
          /** @type {string} */ (pairs[i]),
          t(/** @type {string} */ (pairs[i + 1])),
        );
    };
    document.title = t("title");
    document.documentElement.lang = language();
    const title = /** @type {Element} */ (page.querySelector(".desk-header-title"));
    title.textContent = t("title");
    set(/** @type {Element} */ (page.querySelector("[role=tablist]")), "aria-label", "page.views");
    for (const tab of tabs) tab.textContent = t(`mode.${tab.dataset.mode}`);
    set(search, "placeholder", "search.placeholder", "aria-label", "search.placeholder");
    filters.textContent = t("filters.title");
    syncButton.textContent = t("sync");
    notesButton.textContent = t("writeNotes");
    set(rail, "aria-label", "filters.title");
    set(canvas, "aria-label", "canvas.label");
    set(days, "aria-label", "days.label");
    set(panel, "aria-label", "panel.label");
  }
  words();

  function toggleFilters(/** @type {boolean | undefined} */ open) {
    const shown = open ?? !page.classList.contains("show-filters");
    page.classList.toggle("show-filters", shown);
    filters.setAttribute("aria-expanded", String(shown));
  }

  async function writeAll() {
    chip.textContent = t("notes.writing");
    try {
      const done = await actions.writeNotes();
      chip.textContent = t("notes.done", { count: done.written, folder: done.folder });
    } catch (error) {
      chip.textContent = t("notes.failed", {
        why: error instanceof Error ? error.message : String(error),
      });
    }
  }

  function drawEmpty(/** @type {any} */ s) {
    const off = s.status === "off";
    empty.hidden = !(off || s.status === "loading" || (s.status !== "ready" && !s.scene));
    if (empty.hidden) return;
    const text =
      s.status === "error"
        ? s.problem
          ? t(s.problem)
          : s.message || t("error.read")
        : t(WORDS[/** @type {keyof typeof WORDS} */ (s.status)] ?? "");
    // A failure says what failed and offers a retry; otherwise the desk's empty state, with the
    // one action that fills the page when there is one.
    if (s.status === "error") {
      fill(empty, [
        el(
          "div",
          { class: "desk-error" },
          el("p", {}, text),
          el(
            "button",
            { type: "button", class: "desk-btn", onclick: () => actions.sync() },
            t("empty.retry"),
          ),
        ),
      ]);
      return;
    }
    fill(empty, [
      el(
        "div",
        { class: "desk-empty" },
        el("p", { class: "desk-empty-title" }, off ? t("empty.off.title") : text),
        off && el("p", {}, text),
        off &&
          el(
            "button",
            {
              type: "button",
              class: "desk-btn desk-btn-primary",
              onclick: () => actions.connect(),
            },
            t("empty.connect"),
          ),
      ),
    ]);
  }

  return {
    render(/** @type {any} */ s) {
      last = s;
      for (const tab of tabs)
        tab.setAttribute("aria-selected", String(tab.dataset.mode === s.mode));
      const sessions = Object.values(s.counts.agents).reduce(
        (/** @type {number} */ a, b) => a + Number(b),
        0,
      );
      chip.textContent =
        s.status === "ready"
          ? t("chip.sessions", { count: sessions })
          : s.status === "reading"
            ? t("chip.reading")
            : s.status === "error"
              ? t("chip.error")
              : "";
      chip.hidden = !chip.textContent;
      if (search.value.trim() !== s.query) search.value = s.query;
      syncButton.hidden = s.status === "off" || s.status === "loading";
      notesButton.hidden = s.status !== "ready";
      page.classList.toggle("has-selection", Boolean(s.panel));
      drawRail(rail, s, actions);
      drawPanel(panel, s, actions);
      drawDays(days, s.days);
      drawEmpty(s);
      // Until there is something to draw, the page is the words above alone: no filters or details.
      page.classList.toggle("is-empty", !empty.hidden);
      fill(
        legend,
        AGENTS.filter((a) => s.counts.agents[a]).map((a) =>
          el("span", {}, dot(AGENT_TOKENS[a]), AGENT_NAMES[a]),
        ),
      );
      noteBox.hidden = s.mode !== "note" || !s.note;
      if (!noteBox.hidden) /** @type {any} */ (note).source = readable(s.note.markdown);
      stage.show({
        scene: s.scene,
        only: s.only,
        selected: s.selected,
        marked: s.marked,
        fitKey: s.fitKey,
      });
    },
    /** The desk's language changed: the page's own words are set again. */
    words,
    retheme() {
      stage.retheme();
      if (last) this.render(last);
    },
  };
}
