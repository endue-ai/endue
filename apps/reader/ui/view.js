// The reader's DOM: the title and format, a toolbar (contents, page or chapter with go-to, zoom and
// fit, search, bookmark, note), the side panel, and one of four bodies: continuous pages, a
// chapter, a password field for a locked PDF, or the details of a file it cannot show. App keys
// are only those the desk leaves free; Mod+S, Mod+O, Mod+W and Mod+K are never prevented.

import { showError, showStatus } from "@endue-ai/ui";
import { createChapters } from "./chapters.js";
import { createFind } from "./find.js";
import { sizeInWords } from "./formats/bytes.js";
import { whyOf } from "./formats/errors.js";
import { createPages } from "./pages.js";
import { createProgress } from "./progress.js";
import { createSide } from "./side.js";
import { fillWords, formatName, number, onChange, t } from "./words.js";

/**
 * @typedef {import("@endue-ai/ui").Status} Status
 * @typedef {import("./reader.js").ShownModel} ShownModel
 * @typedef {import("./marks.js").At} At
 * @typedef {import("./open.js").Target} Target
 * @typedef {{ moved(at: At): unknown, zoomed(zoom: number): unknown, bookmark(at: At, label: string): unknown,
 *   note(at: At, text: string): unknown, forget(kind: "bookmarks" | "notes", index: number): unknown,
 *   unlock(password: string): unknown, reload?(): unknown, external?(url: string): unknown }} Actions
 */

const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

/** @param {Document} doc @param {Actions} actions */
export function createView(doc, actions) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const [title, detail, tools, status, docPane] = ["title", "detail", "tools", "status", "doc"].map(
    byId,
  );
  const pageInput = /** @type {HTMLInputElement} */ (byId("page"));
  const zoomOut = byId("zoom-out");
  const zoomShown = byId("zoom");
  /** @type {ShownModel | null} */
  let model = null;
  let zoom = 1;
  let generation = 0;

  const book = () => model?.book ?? null;
  const reflowed = () => book()?.kind === "chapters";
  const count = () => {
    const b = book();
    return b?.kind === "pages" ? b.pages.length : b?.kind === "chapters" ? b.chapters.length : 0;
  };
  /** What the status line says, and its button, to say again when the language changes. @type {{ text: Status | (() => Status), act?: { label: string, id?: string, run(): void } }} */
  let said = { text: "" };
  const sayAgain = () => {
    const { text, act } = said;
    showStatus(status, typeof text === "function" ? text() : text);
    if (!act) return;
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "desk-btn desk-btn-quiet";
    b.textContent = act.id ? t(act.id) : act.label;
    b.addEventListener("click", () => {
      said = { text: "" };
      showStatus(status, "");
      act.run();
    });
    status.append(" ", b);
  };
  /** Say `text` (or what it returns, again after a change of language); with `act`, a button after it (Undo, CT-22) labelled by `label` (and `id`, its words, to say again), until the next words. */
  const say = (
    /** @type {Status | (() => Status)} */ text,
    /** @type {{ label: string, id?: string, run(): void } | undefined} */ act = undefined,
  ) => {
    said = { text, act };
    sayAgain();
  };
  const unitWord = () => t(reflowed() ? "unit.chapter" : "unit.page");
  const unitName = (/** @type {number} */ unit) =>
    t(reflowed() ? "chapter.n" : "page.n", { n: unit + 1 });
  const placeName = (/** @type {number} */ unit, /** @type {number} */ offset = 0) => {
    const b = book();
    if (b?.kind !== "chapters") return t("page.n", { n: unit + 1 });
    const name = b.chapters[unit]?.title || t("chapter.n", { n: unit + 1 });
    return offset > 0.02 ? t("place.percent", { name, percent: Math.round(offset * 100) }) : name;
  };
  const current = () => (reflowed() ? chapters.current() : pages.current());

  /** Show the counter and the buttons for the unit on screen. */
  const counter = (/** @type {number} */ unit) => {
    pageInput.value = String(unit + 1);
    pageInput.max = String(count());
    byId("count").textContent = `/ ${count()}`;
    /** @type {HTMLButtonElement} */ (byId("prev")).disabled = unit <= 0;
    /** @type {HTMLButtonElement} */ (byId("next")).disabled = unit >= count() - 1;
    if (reflowed()) {
      /** @type {HTMLButtonElement} */ (byId("chapter-prev")).disabled = unit <= 0;
      /** @type {HTMLButtonElement} */ (byId("chapter-next")).disabled = unit >= count() - 1;
    }
  };
  const moved = (/** @type {At} */ at) => {
    if (String(at.unit + 1) !== pageInput.value) counter(at.unit);
    actions.moved(at);
  };
  const external = (url) => actions.external?.(url);
  const progress = createProgress(doc.querySelector("desk-progress"), say);
  const work = (detail, operation) => progress.run(detail, operation);

  const pages = createPages(doc, byId("pages"), docPane, {
    moved,
    reload: () => actions.reload?.(),
    go: (unit) => goTo({ unit }),
    external,
    work,
  });
  /** A chapter that could not be shown says why where its paper was. */
  const chapterFailed = (/** @type {import("@endue-ai/ui").ErrorPanel | null} */ panel) => {
    showError(byId("chapter-failed"), panel && { ...panel, look: "page" });
    byId("chapter").hidden = panel !== null || !reflowed();
  };
  const chapters = createChapters(byId("chapter"), docPane, {
    failed: chapterFailed,
    moved,
    go: (target) => goTo(target),
    external,
    work,
  });

  /** Go to a page, or a chapter and an anchor or offset in it. */
  async function goTo(/** @type {Target & { offset?: number }} */ target) {
    const currentGeneration = ++generation;
    const b = book();
    if (!b || count() === 0) return null;
    const unit = Math.max(0, Math.min(count() - 1, target.unit));
    counter(unit);
    say(() => t(reflowed() ? "go.chapter" : "go.page", { n: unit + 1, count: count() }));
    if (b.kind === "chapters") {
      const root = await chapters.show(b, unit, target);
      if (generation !== currentGeneration) return null;
      actions.moved(chapters.current());
      return root;
    }
    pages.goTo(unit, target.offset ?? 0);
    return pages.drawn(unit);
  }

  const side = createSide(doc, {
    go: (target) => void goTo(target),
    forget: (kind, index) => actions.forget(kind, index),
    note: (text) => actions.note(side.noteAt(), text),
    placeName,
  });
  const find = createFind(doc, {
    book: () => {
      const b = book();
      return b && (b.kind === "pages" || b.kind === "chapters") ? b : null;
    },
    count,
    current: () => current().unit,
    show: (unit) => goTo({ unit }),
    unitName,
    reflowed,
    status: () => {},
  });

  const showZoom = () => {
    const percent = number(Math.round(zoom * 100) / 100, { style: "percent" });
    zoomShown.textContent = percent;
    zoomShown.setAttribute("aria-label", t("zoom.label", { percent }));
  };
  const updateZoomButtons = () => {
    /** @type {HTMLButtonElement} */ (zoomOut).disabled = zoom <= (STEPS[0] ?? 0.25);
    /** @type {HTMLButtonElement} */ (byId("zoom-in")).disabled = zoom >= (STEPS.at(-1) ?? 5);
  };
  const setZoom = (/** @type {number} */ next, keep = true) => {
    const z = Math.max(STEPS[0] ?? 0.25, Math.min(STEPS.at(-1) ?? 5, next));
    zoom = reflowed() ? chapters.zoom(z) : pages.zoom(z);
    showZoom();
    updateZoomButtons();
    if (keep) actions.zoomed(zoom);
  };
  const zoomBy = (/** @type {1 | -1} */ direction) => {
    const next =
      direction > 0
        ? STEPS.find((s) => s > zoom + 0.001)
        : [...STEPS].reverse().find((s) => s < zoom - 0.001);
    if (next !== undefined) setZoom(next);
  };

  /** Show exactly one of the bodies. */
  const body = (/** @type {"empty" | "pages" | "chapter" | "unlock" | "details"} */ which) => {
    for (const id of ["empty", "pages", "chapter", "unlock", "details"])
      byId(id).hidden = id !== which;
    byId("chapter-nav").hidden = which !== "chapter";
    showError(byId("chapter-failed"), null);
  };

  const details = (/** @type {Extract<ShownModel["book"], { kind: "details" }>} */ d) => {
    byId("details-title").textContent = t("details.title", { name: d.name });
    byId("details-why").textContent = whyOf(d);
    const facts = [
      { label: "Name", value: d.name },
      { label: "Size", value: sizeInWords(d.size) },
      { label: "Format", value: formatName(d.format) },
      ...d.facts,
    ];
    byId("details-facts").replaceChildren(
      ...facts.flatMap(({ label, value }) => {
        const dt = doc.createElement("dt");
        const known = t(`fact.${label.toLowerCase()}`);
        dt.textContent = known === `fact.${label.toLowerCase()}` ? label : known;
        const dd = doc.createElement("dd");
        dd.textContent = value;
        return [dt, dd];
      }),
    );
  };

  /** The title and what is under it. */
  const heading = () => {
    const b = book();
    title.textContent = model ? model.name : t("title.empty");
    detail.textContent =
      !model || !b
        ? ""
        : b.kind === "details" || b.kind === "password"
          ? `${formatName(b.format)} · ${model.path}`
          : `${formatName(b.format)}${b.title ? ` · ${b.title}` : ""} · ${model.path}`;
  };
  const unlockWhy = () => {
    const b = book();
    byId("unlock-why").textContent = t(
      b?.kind === "password" && b.wrong ? "unlock.wrong" : "unlock.locked",
    );
  };
  /** The words that say page or chapter, by what is open. */
  const units = () => {
    byId("page-label").textContent = unitWord();
    byId("prev").setAttribute(
      "aria-label",
      t(reflowed() ? "nav.previousChapter" : "nav.previousPage"),
    );
    byId("next").setAttribute("aria-label", t(reflowed() ? "nav.nextChapter" : "nav.nextPage"));
  };
  /** The desk's language changed: every word on the page again, in place. */
  const relabel = () => {
    fillWords(doc);
    heading();
    if (book()?.kind === "password") unlockWhy();
    if (book()?.kind === "details") details(/** @type {any} */ (book()));
    if (count() > 0) units();
    showZoom();
    side.relabel();
    find.relabel();
    pages.relabel();
    chapters.relabel();
    sayAgain();
  };
  fillWords(doc);
  showZoom();
  onChange(relabel);

  // The toolbar.
  byId("prev").addEventListener("click", () => void goTo({ unit: current().unit - 1 }));
  byId("next").addEventListener("click", () => void goTo({ unit: current().unit + 1 }));
  byId("chapter-prev").addEventListener("click", () => void goTo({ unit: current().unit - 1 }));
  byId("chapter-next").addEventListener("click", () => void goTo({ unit: current().unit + 1 }));
  pageInput.addEventListener("change", () => {
    const n = Number.parseInt(pageInput.value, 10);
    if (Number.isInteger(n)) void goTo({ unit: n - 1 });
  });
  zoomOut.addEventListener("click", () => zoomBy(-1));
  byId("zoom-in").addEventListener("click", () => zoomBy(1));
  byId("fit-width").addEventListener("click", () => setZoom(pages.fit("width")));
  byId("fit-page").addEventListener("click", () => setZoom(pages.fit("page")));
  byId("find-toggle").addEventListener("click", () => find.open());
  byId("bookmark").addEventListener("click", () => {
    const at = current();
    void actions.bookmark(at, placeName(at.unit, at.offset));
  });
  byId("add-note").addEventListener("click", () => side.addNote(current()));
  byId("unlock").addEventListener("submit", (event) => {
    event.preventDefault();
    const field = /** @type {HTMLInputElement} */ (byId("password"));
    const password = field.value;
    field.value = "";
    void actions.unlock(password);
  });

  // App keys: only those the desk's keymap leaves free.
  doc.addEventListener("keydown", (event) => {
    // A page whose body was replaced (a reload of the markup) leaves this view behind: it stays quiet.
    if (!model || event.defaultPrevented || !docPane.isConnected) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key;
    const typing = /** @type {HTMLElement | null} */ (event.target)?.closest?.(
      "input, textarea, select",
    );
    const open = book()?.kind === "pages" || book()?.kind === "chapters";
    /** @type {(() => unknown) | undefined} */
    let act;
    if (mod && !event.altKey && open) {
      const lower = key.toLowerCase();
      if (lower === "f" && !event.shiftKey) act = () => find.open();
      else if (lower === "g")
        act = () => {
          if (!find.isOpen()) find.open();
          return event.shiftKey ? find.previous() : find.next();
        };
      else if (key === "=" || key === "+") act = () => zoomBy(1);
      else if (key === "-" || key === "_") act = () => zoomBy(-1);
      else if (key === "0") act = () => setZoom(1);
    } else if (key === "Escape" && !mod) {
      if (find.isOpen()) act = () => find.close();
      else if (side.isOpen())
        act = () => {
          side.open(false);
          docPane.focus();
        };
    } else if (!mod && !event.altKey && !typing && open) {
      const unit = current().unit;
      if (key === "ArrowLeft") act = () => goTo({ unit: unit - 1 });
      else if (key === "ArrowRight") act = () => goTo({ unit: unit + 1 });
      else if (key === "Home" && !reflowed()) act = () => goTo({ unit: 0 });
      else if (key === "End" && !reflowed()) act = () => goTo({ unit: count() - 1 });
    }
    if (!act) return;
    event.preventDefault();
    void act();
  });

  return {
    progress: (value) => progress.set(value),
    go: goTo,
    /** @param {number | "fit"} level */
    zoom(level) {
      setZoom(level === "fit" ? (reflowed() ? 1 : pages.fit("page")) : level);
      return zoom;
    },
    /** @param {ShownModel | null} next */
    show(next) {
      generation++;
      progress.clear();
      model = next;
      find.reset();
      const b = next?.book;
      heading();
      const readable = b?.kind === "pages" || b?.kind === "chapters";
      tools.hidden = !readable;
      if (!readable) side.open(false);
      const outline = b?.kind === "pages" ? b.outline : undefined;
      side.contents(readable && !outline ? b : null);
      void outline?.().then((toc) => book() === b && side.contents({ toc }));
      side.marks(readable && next ? next : null);
      if (!next || !b) {
        pages.clear();
        chapters.clear();
        return body("empty");
      }
      if (b.kind === "details") {
        pages.clear();
        chapters.clear();
        details(b);
        return body("details");
      }
      if (b.kind === "password") {
        pages.clear();
        chapters.clear();
        unlockWhy();
        return body("unlock");
      }
      units();
      /** @type {HTMLButtonElement} */ for (const id of ["fit-width", "fit-page"])
        byId(id).disabled = b.kind === "chapters";
      const at = { unit: Math.min(next.at.unit, count() - 1), offset: next.at.offset };
      if (b.kind === "pages") {
        chapters.clear();
        body("pages");
        zoom = pages.load(b, { at, zoom: next.zoom });
      } else {
        pages.clear();
        body("chapter");
        zoom = chapters.zoom(next.zoom ?? 1);
        void chapters.show(b, at.unit, { offset: at.offset });
      }
      showZoom();
      updateZoomButtons();
      counter(at.unit);
    },
    /** @param {ShownModel} next */
    marks(next) {
      model = next;
      side.marks(next);
    },
    status: say,
    focus() {
      const b = book();
      if (b?.kind === "password") byId("password").focus();
      else docPane.focus();
    },
  };
}
