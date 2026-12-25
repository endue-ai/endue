// The DOM for the docs app: the header, toolbar, outline, pages, comments panel, find, zoom, the
// details view and a status live region, in the desk's language (`messages`, said again on a change).
// Pages are drawn a few at a time (draw.js); in a narrow page the panels fold over them (panels.js);
// where the person is can be read and gone back to (place.js). Chords the desk binds (Mod+S, Mod+O,
// Mod+W, Mod+K) are never prevented. A link goes to `actions.external`; the opening's progress is
// the page's <desk-progress>.
import { showStatus } from "@endue-ai/ui";
import { formatText, reasonText } from "../said.js";
import { renderDetails } from "./details.js";
import { createDraw } from "./draw.js";
import { createEmpty } from "./empty.js";
import { createFind } from "./find.js";
import { writeLabels } from "./labels.js";
import { createPanels, headingsOf, renderComments, renderOutline } from "./panels.js";
/** @typedef {{ heading?: string, text?: string, page?: number }} DocTarget */
/** @typedef {{ page: number | null, pageText: string, heading: string | null, selection: string, zoom: number }} DocPosition */
/** @typedef {{ position(): DocPosition, navigate(target: DocTarget): Promise<DocPosition>,
 *   zoom(level: number | "fit"): DocPosition }} DocControls */
import { goTo as scrollTo, whereIn } from "./place.js";
import { positionIn } from "./position.js";
import { createProgress } from "./progress.js";
import { relabelPages } from "./relabel.js";
import { fitZoomOf, nextZoom } from "./zoom.js";

/**
 * @typedef {import("../docs.js").Shown} Shown
 * @typedef {import("../docs.js").Where} Where
 * @typedef {import("../model.js").DocModel} DocModel
 */

/** How long a search waits for the next letter typed. */
const TYPING = 150;

/**
 * @param {Document} doc
 * @param {import("@endue-ai/app-sdk").AppMessages} messages
 * @param {{ external?(url: string): unknown }} [actions]
 */
export function createView(doc, messages, actions = {}) {
  const { t } = messages;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const name = byId("doc-name");
  const format = byId("doc-format");
  const badge = byId("doc-badge");
  const tools = byId("tools");
  const layout = byId("layout");
  const outline = byId("outline");
  const desk = byId("desk");
  const sheet = byId("sheet");
  const commentsPanel = byId("comments");
  const details = byId("details");
  const status = byId("status");
  const findBar = byId("find");
  const findText = /** @type {HTMLInputElement} */ (byId("find-text"));
  const findCount = byId("find-count");
  const outlineToggle = byId("outline-toggle");
  const commentsToggle = byId("comments-toggle");
  const zoomLevel = byId("zoom-level");
  const find = createFind(sheet);
  /** @type {DocModel | null} */
  let model = null;
  /** What is on screen, for the words said again when the language changes. @type {Shown | null} */
  let current = null;
  let token = 0;
  let zoom = 1;
  /** Until the person zooms, a page wider than the desk is fitted to it. */
  let zoomed = false;
  /** @type {string | null} */
  let selected = null;
  /** @type {Promise<void>} */
  let drawn = Promise.resolve();
  const draw = createDraw(doc, sheet, t);
  const empty = createEmpty(doc);
  const panels = createPanels(doc, {
    outline,
    comments: commentsPanel,
    outlineToggle,
    commentsToggle,
  });

  /** What the status line says, worded again when the language changes. @type {() => import("@endue-ai/ui").Status} */
  let saying = () => "";
  const say = (/** @type {() => import("@endue-ai/ui").Status} */ words) => {
    saying = words;
    showStatus(status, words());
  };

  const setZoom = (/** @type {number} */ value) => {
    zoom = Math.min(4, Math.max(0.25, Math.round(value * 100) / 100));
    sheet.style.zoom = String(zoom);
    zoomLevel.textContent = `${Math.round(zoom * 100)}%`;
  };
  const zoomBy = (/** @type {1 | -1} */ step) => {
    zoomed = true;
    setZoom(nextZoom(zoom, step));
  };
  const fitZoom = () => fitZoomOf(doc, desk, sheet, model);
  const fitWidth = () => {
    zoomed = true;
    const value = fitZoom();
    if (value) setZoom(value);
  };

  const goTo = async (/** @type {string} */ id) => {
    // A panel over the pages folds to show where it went.
    panels.fold();
    // A heading the batches have not drawn yet is waited for.
    if (!doc.getElementById(id)) await drawn;
    const el = doc.getElementById(id);
    el?.scrollIntoView?.({ block: "start" });
    if (el) say(() => t("status.wentTo", { heading: (el.textContent ?? "").slice(0, 200) }));
  };
  const outlineList = renderOutline(
    doc,
    byId("outline-list"),
    byId("outline-empty"),
    (id) => void goTo(id),
  );

  const select = (/** @type {string | null} */ id) => {
    selected = id;
    for (const el of Array.from(sheet.querySelectorAll(".is-selected")))
      el.classList.remove("is-selected");
    comments.mark(id);
    if (!id) return;
    panels.fold();
    const marked = Array.from(sheet.querySelectorAll("[data-comments]")).filter((el) =>
      /** @type {HTMLElement} */ (el.dataset.comments ?? "").split(" ").includes(id),
    );
    for (const el of marked) el.classList.add("is-selected");
    marked[0]?.scrollIntoView?.({ block: "center" });
    const comment = model?.comments.find((c) => c.id === id);
    say(() =>
      marked.length
        ? t("status.commentBy", { author: comment?.author || t("comments.unknownLower") })
        : t("status.commentGone"),
    );
  };
  const comments = renderComments(doc, byId("comment-list"), (id) => select(id), messages);

  const detailEls = () => ({
    facts: byId("details-facts"),
    reason: byId("details-reason"),
    preview: /** @type {HTMLImageElement} */ (byId("details-preview")),
    url: byId("details-url"),
  });

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let typing;
  const closeFind = () => {
    clearTimeout(typing);
    typing = undefined;
    findBar.hidden = true;
    find.clear();
    findCount.textContent = "";
  };
  const openFind = () => {
    findBar.hidden = false;
    findText.focus();
    findText.select?.();
  };
  const runFind = () => {
    clearTimeout(typing);
    typing = undefined;
    const count = find.search(findText.value);
    if (count) find.first();
    showCount();
  };
  const countWords = () =>
    !findText.value
      ? ""
      : find.count
        ? t("find.count", { current: find.current + 1, count: find.count })
        : t("find.none");
  const showCount = () => {
    findCount.textContent = countWords();
    if (findCount.textContent) say(countWords);
  };
  const step = (/** @type {"next" | "previous"} */ way) => {
    if (typing !== undefined) runFind();
    find[way]();
    showCount();
  };
  findText.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(runFind, TYPING);
  });
  findText.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    step(event.shiftKey ? "previous" : "next");
  });
  byId("find-next").addEventListener("click", () => step("next"));
  byId("find-prev").addEventListener("click", () => step("previous"));
  byId("find-close").addEventListener("click", closeFind);
  byId("find-open").addEventListener("click", openFind);
  byId("zoom-in").addEventListener("click", () => zoomBy(1));
  byId("zoom-out").addEventListener("click", () => zoomBy(-1));
  byId("zoom-fit").addEventListener("click", fitWidth);
  sheet.addEventListener("click", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    const link = target.closest?.("a");
    if (link) {
      event.preventDefault();
      actions.external?.(link.getAttribute("href") ?? "");
      return;
    }
    const ref = /** @type {HTMLElement | null} */ (target.closest?.(".noteref"));
    if (ref) void goTo(`docs-note-${ref.dataset.note ?? ""}`);
  });
  sheet.addEventListener("auxclick", (event) => {
    if (/** @type {HTMLElement} */ (event.target).closest?.("a")) event.preventDefault();
  });

  doc.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || !model || !sheet.isConnected) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod && !event.altKey && key === "f") openFind();
    else if (mod && !event.altKey && key === "g") {
      if (!findText.value) openFind();
      else step(event.shiftKey ? "previous" : "next");
    } else if (mod && (key === "=" || key === "+")) zoomBy(1);
    else if (mod && (key === "-" || key === "_")) zoomBy(-1);
    else if (mod && key === "0") {
      zoomed = true;
      setZoom(1);
    } else if (key === "escape" && !findBar.hidden) closeFind();
    else if (key === "escape" && selected) select(null);
    else if (!(key === "escape" && panels.fold())) return;
    event.preventDefault();
  });

  writeLabels(doc, t);
  messages.onChange(() => {
    writeLabels(doc, t);
    name.textContent = current ? current.name : t("header.none");
    format.textContent = current ? formatText(t, current.doc.format, current.doc.formatName) : "";
    if (model) {
      commentsToggle.textContent = t("toolbar.comments", { count: model.comments.length });
      comments.render(model.comments);
      comments.mark(selected);
      relabelPages(sheet, t);
    } else if (current?.doc.kind === "details") {
      renderDetails(doc, detailEls(), /** @type {never} */ (current), messages);
    }
    findCount.textContent = countWords();
    showStatus(status, saying());
  });

  const position = () =>
    positionIn({ doc, desk, sheet, zoom, active: model !== null && !layout.hidden });

  return {
    position,
    /** @param {DocTarget} target */
    async navigate({ heading, text, page } = {}) {
      const current = model;
      if (!current) throw new Error("Docs has no open document.");
      await drawn;
      if (current !== model || layout.hidden) throw new Error("The document changed.");
      if ([heading, text, page].filter((value) => value !== undefined).length !== 1)
        throw new Error("Give exactly one heading, text or page.");
      if (heading !== undefined) {
        const name = heading.trim().toLocaleLowerCase();
        const found = headingsOf(current).list.filter(
          (entry) => entry.id === heading || entry.text.trim().toLocaleLowerCase() === name,
        );
        if (found.length !== 1)
          throw new Error("Choose one document heading by its exact name or ID.");
        await goTo(found[0].id);
      } else if (text !== undefined) {
        const query = text.trim();
        if (!query || !find.search(query))
          throw new Error("The document has no match for that text.");
        panels.fold();
        findBar.hidden = false;
        findText.value = query;
        find.first();
        showCount();
      } else {
        if (!Number.isSafeInteger(page) || page < 1 || page > sheet.childElementCount)
          throw new Error("That page is outside the document.");
        panels.fold();
        scrollTo(desk, sheet, { page: page - 1, down: 0, across: 0 });
      }
      if (current !== model) throw new Error("The document changed.");
      return position();
    },
    /** @param {number | "fit"} level */
    zoom(level) {
      if (!model || layout.hidden) throw new Error("Docs has no open document.");
      if (level === "fit") fitWidth();
      else {
        if (!(level >= 0.25 && level <= 4)) throw new Error("Zoom needs a level from 0.25 to 4.");
        zoomed = true;
        setZoom(level);
      }
      return position();
    },
    /**
     * @param {Shown | null} shown
     * @param {Where} [where] where to put the view: its place (null: the first page) and the zoom
     *   the person chose (null: the view's). Without it the same document stays where it is and
     *   another starts at its first page.
     */
    async show(shown, where) {
      const mine = ++token;
      const before = model;
      find.clear();
      selected = null;
      for (const el of Array.from(sheet.querySelectorAll(".is-selected")))
        el.classList.remove("is-selected");
      const document_ = shown?.doc.kind === "document" ? shown.doc : null;
      model = document_;
      current = shown;
      name.textContent = shown ? shown.name : t("header.none");
      format.textContent = shown ? formatText(t, shown.doc.format, shown.doc.formatName) : "";
      badge.hidden = !document_?.textOnly;
      byId("doc-tier").hidden = !shown;
      tools.hidden = !document_;
      layout.hidden = !document_;
      details.hidden = shown?.doc.kind !== "details";
      empty.show(!shown);
      if (!findBar.hidden && !document_) closeFind();
      if (!shown) {
        sheet.replaceChildren();
        return;
      }
      if (shown.doc.kind === "details") {
        sheet.replaceChildren();
        const details_ = /** @type {Shown & { doc: import("../model.js").Details }} */ (shown);
        renderDetails(doc, detailEls(), details_, messages);
        const { reason } = shown.doc;
        say(() => reasonText(t, reason));
        return;
      }
      const docModel = shown.doc;
      sheet.classList.toggle("text-only", docModel.textOnly);
      outlineList(headingsOf(docModel).list);
      comments.render(docModel.comments);
      const count = docModel.comments.length;
      commentsToggle.hidden = count === 0;
      commentsToggle.textContent = t("toolbar.comments", { count });
      panels.show(count > 0);
      // The zoom is set before the pages are drawn: changing it afterwards lays every page out again.
      if (where?.zoom) {
        zoomed = true;
        setZoom(where.zoom);
      } else {
        const fitted = zoomed ? undefined : fitZoom();
        setZoom(fitted && fitted < 1 ? fitted : zoomed ? zoom : 1);
      }
      drawn = draw(docModel, () => mine === token).catch(() => {
        // A model the renderer cannot draw still says so instead of leaving a blank page.
        sheet.replaceChildren();
        layout.hidden = true;
        tools.hidden = true;
        details.hidden = false;
        renderDetails(
          doc,
          detailEls(),
          {
            ...shown,
            doc: {
              kind: "details",
              format: docModel.format,
              formatName: docModel.formatName,
              reason: { id: "reason.undrawable" },
            },
          },
          messages,
        );
      });
      await drawn;
      if (mine !== token || layout.hidden) return;
      if (where || before !== docModel) scrollTo(desk, sheet, where?.at ?? null);
      if (!findBar.hidden && findText.value) runFind();
      relabelPages(sheet, t);
      const pages = sheet.childElementCount;
      say(() => {
        const words = { name: shown.name, pages: t("count.pages", { count: pages }) };
        return count
          ? t("status.summaryComments", { ...words, comments: t("count.comments", { count }) })
          : t("status.summary", words);
      });
    },
    /** Where the view is in the document on screen, and the zoom the person chose. @returns {Where} */
    where: () => ({
      at: model && !layout.hidden ? whereIn(desk, sheet) : null,
      zoom: zoomed ? zoom : null,
    }),
    status: (/** @type {import("@endue-ai/ui").Status} */ said) => say(() => said),
    progress: createProgress(doc),
    focus() {
      if (!layout.hidden) desk.focus();
      else empty.focus();
    },
  };
}
