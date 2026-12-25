// The DOM for the web app: the file's name and format, a Source toggle, a bar for what a page
// left out, the progress of an opening (Cancel stops it), and one of a page (in a shadow root), a
// list of entries beside a page, a link card, an outline or a file's details. A status live
// region says what happened. Links go to the app: within the page, to a local file, or out to
// the browser. Chords (Mod+S, Mod+O, Mod+W, Mod+K) are never prevented, so the SDK passes them on.
import { caught, showStatus } from "@endue-ai/ui";
import { createEmpty } from "./empty.js";
import { localPath } from "./links.js";
import { createSource } from "./source.js";
import { respeak, speak, speakFailure } from "./spoken.js";
import { createPageView } from "./view-page.js";
import {
  markEntry,
  renderCard,
  renderDetails,
  renderEntries,
  renderOutline,
} from "./view-parts.js";
import { createWords } from "./words.js";

/**
 * @typedef {import("./web.js").Shown} Shown
 * @typedef {import("./formats.js").Model} Model
 * @typedef {import("./formats.js").PageInput} PageInput
 * @typedef {import("./resources.js").Left} Left
 * @typedef {import("./web.js").Job} Job
 * @typedef {import("./web.js").Progress} Progress
 * @typedef {{ open(path: string): unknown, external(url: string): unknown, say(id: string): void }} Actions
 *   say: say a message on the status line
 */

/** A URL without its fragment, or the text itself when it is not one. */
const withoutHash = (/** @type {string} */ href) => {
  try {
    const url = new URL(href);
    url.hash = "";
    return url.href;
  } catch {
    return href;
  }
};

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {Parameters<typeof createWords>[0]} messages
 * @param {{ sliceOver?: number, first?: number }} [options] how pages are parsed and copied
 *   in parts (page.js)
 */
export function createView(doc, actions, messages, options = {}) {
  const words = createWords(messages);
  const { t } = words;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const name = byId("file-name");
  const detail = byId("file-detail");
  const toggle = byId("source-toggle");
  const bar = byId("bar");
  const entriesNav = byId("entries");
  const entryList = byId("entry-list");
  const pageHost = byId("page");
  const pageFailed = byId("page-failed");
  const text = byId("text");
  const card = byId("card");
  const outline = byId("outline");
  const details = byId("details");
  const sourceBox = byId("source");
  const status = byId("status");
  const source = createSource(doc, sourceBox);
  const empty = createEmpty(doc);
  const progressBar = /** @type {import("@endue-ai/ui").DeskProgress | null} */ (
    doc.querySelector("desk-progress")
  );
  let cancel = () => {};
  progressBar?.addEventListener("desk-cancel", () => cancel());

  /** @type {Shown | null} */
  let file = null;
  let selected = 0;
  let sourceOn = false;
  /** The title in what is on screen, and what its page left out. */
  let title = "";
  let left = () => "";
  /** The page on screen, for links within it. @type {PageInput | null} */
  let page = null;

  const link = (/** @type {string} */ href) => {
    if (href.startsWith("#")) return pages.scrollTo(href.slice(1));
    const target = withoutHash(href);
    const hash = href.includes("#") ? href.slice(href.indexOf("#") + 1) : "";
    if (page && target === withoutHash(page.resolver.base)) return pages.scrollTo(hash);
    const model = file?.model;
    if (model?.kind === "entries") {
      const index = model.entries.findIndex(
        (e) => e.page && withoutHash(e.page.resolver.base) === target,
      );
      if (index >= 0) return void select(index).then(() => hash && pages.scrollTo(hash));
    }
    const path = localPath(href);
    if (path) return void actions.open(path);
    void actions.external(href);
  };
  const pages = createPageView(
    doc,
    pageHost,
    { link, submitted: () => actions.say("status.form") },
    t,
    options,
  );

  /** The text the Source button shows for what is on screen. */
  const sourceText = () => {
    const model = file?.model;
    if (!model || model.kind === "details") return undefined;
    if (model.kind === "entries") return model.entries[selected]?.source ?? model.source;
    return model.source;
  };

  /** Say the file's name and format, and what its page left out. */
  const head = () => {
    name.textContent = file ? file.name : t("file.none");
    detail.textContent = file
      ? [words.format(file.model.format), title, file.path].filter(Boolean).join(" · ")
      : "";
    const said = left();
    bar.textContent = said;
    bar.title = said;
    bar.hidden = !said;
  };
  const sayLeft = (/** @type {() => string} */ said) => {
    left = said;
    head();
  };
  /** Say all that the page itself says, in the desk's language. */
  const label = () => {
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (doc.querySelectorAll("[data-t]")))
      el.textContent = t(el.dataset.t ?? "");
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (doc.querySelectorAll("[data-label]")))
      el.setAttribute("aria-label", t(el.dataset.label ?? ""));
    head();
  };
  label();

  let layouts = 0;
  /** Show the content of the file (or of its selected entry), or its source. @param {Job} [job] */
  const layout = async (job) => {
    const mine = ++layouts;
    const model = file?.model;
    const kind = model?.kind;
    const entry = kind === "entries" ? model?.entries[selected] : undefined;
    const shownPage = kind === "page" ? model.page : (entry?.page ?? null);
    const code = sourceText();
    toggle.hidden = code === undefined;
    const showSource = sourceOn && code !== undefined;
    toggle.setAttribute("aria-pressed", String(showSource));
    sourceBox.hidden = !showSource;
    entriesNav.hidden = kind !== "entries" || showSource;
    pageHost.hidden = showSource || !shownPage;
    text.hidden = showSource || !(entry && !entry.page);
    card.hidden = showSource || kind !== "card";
    outline.hidden = showSource || kind !== "outline";
    details.hidden = kind !== "details";
    if (showSource) {
      source.show(code ?? "");
      sayLeft(() => "");
    }
    if (entry && !entry.page) {
      const { text: record = "", note } = entry;
      speak(text, () => (note ? `${record}\n${words.said(note)}` : record));
    }
    speakFailure(pageFailed, () => null);
    page = shownPage;
    const drawn = await pages.draw(shownPage, job);
    // A later layout took over while this page was drawn: it says what is on screen.
    if (mine !== layouts) return;
    if (drawn && "failed" in drawn && !showSource) {
      const { failed } = drawn;
      pageHost.hidden = true;
      speakFailure(pageFailed, () => ({ look: "page", ...caught(failed, t("page.failed")) }));
    }
    if (drawn && !showSource) {
      title = drawn.title || title;
      sayLeft(() => words.left(drawn.left, drawn.empty));
    } else if (!showSource) sayLeft(() => "");
  };

  /** What shows the file and scrolls: its source, the page, a record, a card, an outline, details. */
  const scroller = () =>
    [sourceBox, pageHost, text, card, outline, details].find((el) => !el.hidden);
  /** Put the view `down` its content, again on the next frame: a page's pictures may still load. */
  const scrollDown = (/** @type {number} */ down) => {
    const put = () => {
      const el = scroller();
      if (el) el.scrollTop = down * el.scrollHeight;
    };
    put();
    const win = doc.defaultView;
    if (typeof win?.requestAnimationFrame === "function") win.requestAnimationFrame(put);
  };

  const select = async (/** @type {number} */ index) => {
    selected = index;
    markEntry(entryList, index);
    await layout();
  };

  toggle.addEventListener("click", () => {
    sourceOn = !sourceOn;
    layout().catch(() => {});
  });

  return {
    /** @param {Progress | null} value */
    progress(value) {
      if (!progressBar) return;
      progressBar.hidden = value === null;
      if (!value) {
        cancel = () => {};
        return;
      }
      progressBar.label = value.label;
      progressBar.value = value.value;
      progressBar.max = value.max;
      progressBar.detail = value.detail;
      progressBar.cancelable = true;
      cancel = value.cancel;
    },

    /**
     * @param {Shown | null} shown
     * @param {Job} [job] what an opening draws under
     * @param {import("./keep.js").Where} [where] where the person was in it: the entry, how far down
     */
    async show(shown, job, where) {
      const changed = shown?.model !== file?.model;
      file = shown;
      empty.show(!shown);
      const model = shown?.model;
      title = (model && "title" in model && model.kind !== "card" && model.title) || "";
      head();
      if (changed && model?.kind === "entries") {
        selected = Math.min(model.selected, Math.max(0, model.entries.length - 1));
        entriesNav.dataset.label = `entries.${model.label}`;
        entriesNav.setAttribute("aria-label", t(`entries.${model.label}`));
        renderEntries(doc, entryList, model.entries, (index) => void select(index), words);
      }
      if (model?.kind === "entries" && where?.entry !== undefined)
        selected = Math.min(where.entry, Math.max(0, model.entries.length - 1));
      if (model?.kind === "entries" && (changed || where?.entry !== undefined))
        markEntry(entryList, selected);
      if (changed && model?.kind === "card")
        renderCard(
          doc,
          card,
          model,
          {
            open: (path) => void actions.open(path),
            external: (url) => void actions.external(url),
          },
          words,
        );
      if (changed && model?.kind === "outline")
        renderOutline(doc, outline, model.title, model.outlines, words);
      if (changed && shown && model?.kind === "details")
        renderDetails(doc, details, shown, model, words);
      await layout(job);
      if (where && file === shown) scrollDown(where.down);
    },

    /** Where the person is in the file on screen: how far down it, and the entry chosen. */
    where() {
      if (!file) return null;
      const el = scroller();
      const down = el && el.scrollHeight > 0 ? Math.min(1, el.scrollTop / el.scrollHeight) : 0;
      return { down, ...(file.model.kind === "entries" ? { entry: selected } : {}) };
    },

    /** @param {import("@endue-ai/ui").Status} said */
    status(said) {
      showStatus(status, said);
    },

    /** The desk speaks another language: word again what is on screen, where it is. */
    reword() {
      label();
      respeak(byId("body"));
      pages.reword();
    },

    focus() {
      if (!file) return empty.focus();
      const model = file.model;
      const target = !sourceBox.hidden
        ? sourceBox
        : model?.kind === "entries"
          ? entryList.querySelector('[aria-current="true"]')
          : model?.kind === "card"
            ? (card.querySelector("button") ?? card)
            : model?.kind === "page"
              ? pageHost
              : model
                ? byId("body")
                : null;
      /** @type {HTMLElement | null} */ (target)?.focus();
    },
  };
}
