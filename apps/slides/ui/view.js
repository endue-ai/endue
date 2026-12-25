// The DOM for the slides app: the header (name, format, count, Play), the rail, the slide on screen
// scaled to fit with its notes under it, play mode, the details view, and a status live region.
// Arrows, Page Up/Down, Home and End move between slides; F5 plays from the start and Shift+F5 from
// the slide on screen. Chords (Mod+S, Mod+O, Mod+W, Mod+K) are never prevented. A link on the slide
// (click, or Enter on it) jumps to its slide or goes to `actions.external`; the opening's progress
// is the page's <desk-progress>.
import { showStatus } from "@endue-ai/ui";
import { renderDetails } from "./details.js";
import { createEmpty } from "./empty.js";
import { scaleToFit } from "./fit.js";
import { formatText } from "./formats.js";
import { writeLabels } from "./labels.js";
import { createPlayer } from "./play.js";
import { createRail } from "./rail.js";
import { slideOf } from "./render/links.js";
import { relabelSlides } from "./render/relabel.js";
import { renderSlide } from "./render/slide.js";

/**
 * @typedef {import("./slides.js").Shown} Shown
 * @typedef {import("./deck.js").Deck} Deck
 */

/**
 * The opening's progress in the page's <desk-progress> (@endue-ai/ui), which waits 300 ms before it
 * shows. @param {Document} doc
 * @returns {(value: import("./slides.js").Progress | null) => void}
 */
function createProgress(doc) {
  const bar = /** @type {(HTMLElement & Record<string, unknown>) | null} */ (
    doc.querySelector("desk-progress")
  );
  let cancel = () => {};
  bar?.addEventListener("desk-cancel", () => cancel());
  return (value) => {
    if (!bar) return;
    bar.hidden = value === null;
    cancel = value?.cancel ?? (() => {});
    if (!value) return;
    const { label, max, detail } = value;
    Object.assign(bar, { label, value: value.value, max, detail, cancelable: true });
  };
}

/** Whether a key press belongs to a text field. @param {EventTarget | null} target */
const typing = (target) => {
  const el = /** @type {HTMLElement | null} */ (target);
  return Boolean(
    el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)),
  );
};

/**
 * @param {Document} doc
 * @param {import("@endue-ai/app-sdk").AppMessages} messages
 * @param {{ external?(url: string): unknown }} [actions]
 */
export function createView(doc, messages, actions = {}) {
  const { t } = messages;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const name = byId("deck-name");
  const format = byId("deck-format");
  const count = byId("deck-count");
  const badge = byId("deck-badge");
  const play = /** @type {HTMLButtonElement} */ (byId("play"));
  const main = byId("deck");
  const stage = byId("stage");
  const frame = byId("slide-frame");
  const notes = byId("notes-text");
  const details = byId("details");
  const empty = createEmpty(doc);
  const status = byId("status");
  /** @type {Deck | null} */
  let deck = null;
  /** What is on screen, for the words said again when the language changes. @type {Shown | null} */
  let current = null;
  /** @type {string | null} */
  let buffer = null;
  let index = 0;
  /** Where each open file was left. @type {Map<string, number>} */
  const positions = new Map();

  const fitSlide = () => {
    const slide = /** @type {HTMLElement | null} */ (frame.firstElementChild);
    if (!slide || !deck) return;
    // A margin around the slide, unless the surface is too small to spare one.
    const { clientWidth: w, clientHeight: h } = stage;
    const area = {
      width: Math.max(1, w - (w > 320 ? 24 : 4)),
      height: Math.max(1, h - (h > 200 ? 24 : 4)),
    };
    const { scale, width, height } = scaleToFit(area, deck.size);
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    slide.style.transform = `scale(${scale})`;
  };
  /** What the status line says, worded again when the language changes. @type {() => import("@endue-ai/ui").Status} */
  let saying = () => "";
  const say = (/** @type {() => import("@endue-ai/ui").Status} */ words) => {
    saying = words;
    showStatus(status, words());
    // The status line takes room when it has words: the slide fits what is left.
    fitSlide();
  };
  const Resize = doc.defaultView?.ResizeObserver;
  if (Resize) new Resize(fitSlide).observe(stage);
  doc.defaultView?.addEventListener("resize", fitSlide);

  const rail = createRail(doc, byId("rail"), (i) => go(i), t);
  const player = createPlayer(
    doc,
    {
      left: (at) => {
        go(at);
        stage.focus();
        say(() => t("status.left", { slide: at + 1 }));
      },
      say,
    },
    t,
  );

  /** Show slide i of the deck on screen. @param {number} i */
  function go(i) {
    if (!deck) return;
    index = Math.min(Math.max(0, i), deck.slides.length - 1);
    if (buffer) positions.set(buffer, index);
    const slide = deck.slides[index];
    if (!slide) return;
    frame.replaceChildren(renderSlide(doc, deck, slide, t));
    // The slide on screen puts its links in the tab order; thumbnails keep theirs out.
    const links = /** @type {NodeListOf<HTMLElement>} */ (frame.querySelectorAll("[data-link]"));
    for (const link of links) link.tabIndex = 0;
    frame.style.aspectRatio = `${deck.size.width} / ${deck.size.height}`;
    fitSlide();
    stage.setAttribute(
      "aria-label",
      t("stage.position", { slide: index + 1, slides: deck.slides.length }),
    );
    notes.textContent = slide.notes;
    rail.select(index);
  }

  const startPlay = (/** @type {number} */ from) => {
    if (!deck || deck.slides.length === 0) return;
    const first = deck.slides.findIndex((s) => !s.hidden);
    player.open(deck, from < 0 ? Math.max(0, first) : from);
  };
  play.addEventListener("click", () => startPlay(index));

  /** Follow the link at `target`, if there is one: a slide of this deck, or a URL. */
  const follow = (/** @type {EventTarget | null} */ target, /** @type {boolean} */ playing) => {
    const el = /** @type {HTMLElement | null} */ (target)?.closest?.("[data-link]");
    const link = /** @type {HTMLElement | null} */ (el)?.dataset.link;
    if (!link || !deck) return false;
    const to = slideOf(link);
    if (to === null) actions.external?.(link);
    else if (playing) player.open(deck, to);
    else go(to);
    return true;
  };
  frame.addEventListener("click", (event) => {
    if (follow(event.target, false)) event.preventDefault();
  });
  frame.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !follow(event.target, false)) return;
    event.preventDefault();
    event.stopPropagation();
  });
  // In play mode a click goes on to the next slide, unless it is on a link.
  byId("player-stage").addEventListener(
    "click",
    (event) => {
      if (follow(event.target, true)) event.stopPropagation();
    },
    { capture: true },
  );

  doc.addEventListener("keydown", (event) => {
    // A view whose page was replaced (a test's, or a reload's) no longer answers.
    if (event.metaKey || event.ctrlKey || event.altKey || !stage.isConnected) return;
    if (player.isOpen()) {
      if (player.key(event)) event.preventDefault();
      return;
    }
    if (!deck || typing(event.target)) return;
    const { key, shiftKey } = event;
    if (key === "F5") startPlay(shiftKey ? index : -1);
    else if (shiftKey) return;
    else if (key === "ArrowRight" || key === "ArrowDown" || key === "PageDown") go(index + 1);
    else if (key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp") go(index - 1);
    else if (key === "Home") go(0);
    else if (key === "End") go(deck.slides.length - 1);
    else return;
    event.preventDefault();
  });

  writeLabels(doc, t);
  messages.onChange(() => {
    writeLabels(doc, t);
    const opened = current?.opened;
    name.textContent = current ? current.name : t("header.none");
    format.textContent = opened ? formatText(t, opened.format) : "";
    if (deck) {
      count.textContent = t("count.slides", { count: deck.slides.length });
      stage.setAttribute(
        "aria-label",
        t("stage.position", { slide: index + 1, slides: deck.slides.length }),
      );
      rail.relabel();
      relabelSlides(doc, t);
      player.relabel();
    } else if (current && opened) renderDetails(doc, details, current, messages);
    showStatus(status, saying());
  });

  return {
    /** @param {number} slide */
    showSlide(slide) {
      if (player.isOpen()) player.go(slide);
      else go(slide);
    },
    play: startPlay,
    stop: player.close,
    /**
     * @param {Shown | null} model
     * @param {number} [slide] the slide to show it on (a sleep kept it); else where it was left
     */
    show(model, slide) {
      if (player.isOpen()) player.close();
      const opened = model?.opened;
      deck = opened?.kind === "deck" ? opened.deck : null;
      buffer = model?.buffer ?? null;
      name.textContent = model ? model.name : t("header.none");
      format.textContent = opened ? formatText(t, opened.format) : "";
      count.textContent = deck ? t("count.slides", { count: deck.slides.length }) : "";
      current = model;
      badge.hidden = !deck?.textOnly;
      // Slides opens decks for reading only (CT-21), as the edit tier says beside the format.
      byId("deck-tier").hidden = !opened;
      play.hidden = !deck || deck.slides.length === 0;
      main.hidden = !deck;
      details.hidden = !model || Boolean(deck);
      empty.show(!model);
      rail.build(deck);
      frame.replaceChildren();
      notes.textContent = "";
      if (model && !deck) renderDetails(doc, details, model, messages);
      else details.replaceChildren();
      if (deck) go(slide ?? positions.get(model?.buffer ?? "") ?? 0);
    },
    /** The slide the view last showed of `buffer`, if it showed it. */
    slideOf: (/** @type {string} */ of) =>
      (of === buffer ? player.current() : undefined) ?? positions.get(of),
    status: (/** @type {import("@endue-ai/ui").Status} */ said) => say(() => said),
    progress: createProgress(doc),
    focus() {
      if (deck) stage.focus();
      else if (!details.hidden) details.focus();
      else empty.focus();
    },
  };
}
