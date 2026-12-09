// What the surface calls each list: its tab's title, the kind of row it counts, and the one row a
// list shows while it has nothing to draw: "Reading…", or that its read failed (and, when the
// engine is away, why; another failure's words are in the status line).

import { el } from "./dom.js";
import { LISTS } from "./keys.js";
import { t } from "./words.js";

/** @typedef {import("./view-types.js").ListName} ListName */

/** The message of each list's name. */
const TITLES = /** @type {Record<ListName, string>} */ ({
  overview: "tabs.overview",
  containers: "common.containers",
  compose: "tabs.compose",
  images: "common.images",
  volumes: "common.volumes",
  networks: "common.networks",
});

/** What a list is called, in the desk's language. @param {ListName} name */
export const titleOf = (name) => t(TITLES[name]);

/** The kind of row each list counts. */
export const COUNTED = /** @type {Record<string, string>} */ ({
  containers: "container",
  compose: "project",
  images: "image",
  volumes: "volume",
  networks: "network",
});

/**
 * The row of a list with no model.
 * @param {Document} doc
 * @param {ListName} name
 * @param {boolean} failed Its read failed.
 * @param {boolean} away The engine does not answer.
 */
export function emptyRow(doc, name, failed, away) {
  const text = failed ? t(`list.${away ? "unreadAway" : "unread"}.${name}`) : t("list.reading");
  return el(doc, "div", { class: "row empty" }, el(doc, "span", { class: "desk-muted" }, text));
}

/**
 * The row of tabs for the six lists: a tab reads as its name, and the digit that opens it is its
 * shortcut, not a count (AW-01). Returns what words them again in the desk's language.
 * @param {Document} doc
 * @param {HTMLElement} nav
 * @param {(action: string, ...args: unknown[]) => unknown} act
 */
export function createTabs(doc, nav, act) {
  const buttons = LISTS.map((name, index) => {
    const button = el(doc, "button", {
      type: "button",
      class: "desk-tab",
      role: "tab",
      id: `tab-${name}`,
      "aria-controls": "view",
      "aria-keyshortcuts": String(index + 1),
      tabindex: "-1",
    });
    button.addEventListener("click", () => void act(name));
    nav.append(button);
    return button;
  });
  return () =>
    LISTS.forEach((name, index) => {
      const button = /** @type {HTMLElement} */ (buttons[index]);
      button.setAttribute("title", `${titleOf(name)} (${index + 1})`);
      button.textContent = titleOf(name);
    });
}
