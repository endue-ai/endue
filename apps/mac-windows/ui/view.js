// The page: one card per Mac window, grouped by app, each a button with the window's live picture and
// its title, and beside it a button that keeps the window on the desk as a picture. Cards are kept by window id, so a new list every two seconds changes only what changed
// and a picture never flickers.

import { showError, showStatus } from "@endue-ai/ui";

/**
 * @typedef {import("./windows.js").Group} Group
 * @typedef {import("./windows.js").Card} Card
 * @typedef {import("./live.js").Problem} Problem
 * @typedef {import("./live.js").Os} Os
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {{ press(id: number): void, pin(id: number): void, keep(): void, putBack(): void,
 *   allow(): void, askOs(permission: "screen-recording" | "accessibility"): void }} Actions
 */

/** Put every `data-t` element's words in the desk's language. */
export function label(/** @type {Document} */ doc, /** @type {Say} */ t) {
  for (const element of doc.querySelectorAll("[data-t]")) {
    element.textContent = t(/** @type {string} */ (element.getAttribute("data-t")));
  }
  doc.title = t("title");
}

/** The picture's shape, the window's own, kept between 4:1 and 1:2 so no card is a sliver. */
export const aspectOf = (/** @type {Card["bounds"]} */ bounds) => {
  const ratio = bounds.width / Math.max(bounds.height, 1);
  return Math.min(4, Math.max(0.5, ratio)).toFixed(3);
};

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {Say} t
 */
export function createView(doc, actions, t) {
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const groupsBox = $("groups");
  /** @type {Map<number, HTMLButtonElement>} */
  const cards = new Map();
  /** What stops the page, and the error that said so. @type {{ kind: Problem, error: unknown } | null} */
  let shownProblem = null;

  $("keep").addEventListener("click", () => actions.keep());
  $("put-back").addEventListener("click", () => actions.putBack());
  $("screen-allow").addEventListener("click", () => actions.askOs("screen-recording"));
  $("access-allow").addEventListener("click", () => actions.askOs("accessibility"));

  const titleOf = (/** @type {Card} */ card) => card.title || t("card.untitled");

  /** The problem as the kit draws it: a refusal has Allow, and a failed read is tried again alone. */
  const drawProblem = () => {
    const box = $("problem");
    if (!shownProblem) return showError(box, null);
    const { kind, error } = shownProblem;
    const [title, body] = [t(`problem.${kind}`), t(`problem.${kind}Body`)];
    if (kind === "unsupported") return showError(box, { title, cause: body, tone: "warning" });
    if (kind === "failed") return showError(box, { title, fix: body, error, tone: "warning" });
    const allow = doc.createElement("button");
    allow.type = "button";
    allow.className = "desk-btn";
    allow.textContent = t("allow");
    allow.addEventListener("click", () => actions.allow());
    showError(box, {
      ...{ title, cause: body, error, actions: [allow] },
      ...{ tone: "attention", icon: "lock" },
    });
  };

  /** A card's button, made once per window. */
  const cardFor = (/** @type {Card} */ card) => {
    let button = cards.get(card.id);
    if (!button) {
      button = doc.createElement("button");
      button.className = "mw-card desk-row";
      button.type = "button";
      button.dataset.window = String(card.id);
      const shot = doc.createElement("span");
      shot.className = "mw-shot";
      const img = doc.createElement("img");
      img.alt = "";
      img.hidden = true;
      const blank = doc.createElement("span");
      blank.className = "mw-blank";
      shot.append(img, blank);
      const name = doc.createElement("span");
      name.className = "mw-title";
      const meta = doc.createElement("span");
      meta.className = "mw-meta";
      button.append(shot, name, meta);
      const id = card.id;
      button.addEventListener("click", () => actions.press(id));
      // Beside the card, not in it: a button holds no other button.
      const keep = doc.createElement("button");
      keep.className = "desk-btn desk-btn-quiet mw-pin";
      keep.type = "button";
      keep.addEventListener("click", () => actions.pin(id));
      const item = doc.createElement("div");
      item.className = "mw-item";
      item.append(button, keep);
      cards.set(card.id, button);
    }
    const pin = /** @type {HTMLButtonElement} */ (button.nextElementSibling);
    pin.textContent = t("pin");
    pin.setAttribute("aria-label", t("pin.label", { title: titleOf(card), app: card.app }));
    const [shot, name, meta] = /** @type {HTMLElement[]} */ ([...button.children]);
    /** @type {HTMLElement} */ (shot).style.setProperty("--mw-aspect", aspectOf(card.bounds));
    const blank = /** @type {HTMLElement} */ (shot?.lastElementChild);
    blank.textContent = card.app;
    /** @type {HTMLElement} */ (name).textContent = titleOf(card);
    /** @type {HTMLElement} */ (meta).textContent = card.away ? t("card.away") : "";
    button.dataset.away = String(card.away);
    button.setAttribute("aria-label", t("card.press", { title: titleOf(card), app: card.app }));
    return button;
  };

  const setShot = (/** @type {HTMLButtonElement} */ button, /** @type {string} */ url) => {
    const img = /** @type {HTMLImageElement} */ (button.querySelector("img"));
    if (img.getAttribute("src") !== url) img.src = url;
    img.hidden = false;
    /** @type {HTMLElement} */ (button.querySelector(".mw-blank")).hidden = true;
  };

  return {
    /** Show the groups: cards for new windows, gone ones removed, the rest kept and updated. */
    cards(/** @type {Group[]} */ groups, /** @type {ReadonlyMap<number, string>} */ shots) {
      const seen = new Set();
      const sections = groups.map((group) => {
        const section = doc.createElement("section");
        section.className = "mw-group";
        const header = doc.createElement("h2");
        header.className = "desk-list-header";
        const name = doc.createElement("span");
        name.textContent = group.app;
        const count = doc.createElement("span");
        count.className = "desk-list-count";
        count.textContent = String(group.cards.length);
        header.append(name, count);
        const grid = doc.createElement("div");
        grid.className = "mw-grid";
        for (const card of group.cards) {
          seen.add(card.id);
          const button = cardFor(card);
          const url = shots.get(card.id);
          if (url) setShot(button, url);
          grid.append(/** @type {HTMLElement} */ (button.parentElement));
        }
        section.append(header, grid);
        return section;
      });
      for (const id of [...cards.keys()]) if (!seen.has(id)) cards.delete(id);
      groupsBox.replaceChildren(...sections);
      $("empty").hidden = groups.length > 0 || shownProblem !== null;
    },
    /** A new picture of one window. */
    shot(/** @type {number} */ id, /** @type {string} */ url) {
      const button = cards.get(id);
      if (button) setShot(button, url);
    },
    /** What stops the page, or nothing: the desk's grant refused, no computer use here, a failure. */
    problem(/** @type {Problem | undefined} */ kind, /** @type {unknown} */ error = undefined) {
      shownProblem = kind === undefined ? null : { kind, error };
      drawProblem();
      if (shownProblem) $("empty").hidden = true;
    },
    /** The language changed: the problem is said again. The cards and the page's words follow. */
    speak: drawProblem,
    /** The OS permissions: without Screen Recording no pictures or titles, without Accessibility no press. */
    os(/** @type {Os} */ os) {
      $("screen").hidden = os.screen;
      $("access").hidden = os.access;
    },
    loading(/** @type {boolean} */ on) {
      $("loading").hidden = !on;
    },
    status(/** @type {import("./live.js").Status} */ said) {
      showStatus($("status"), said);
    },
  };
}
