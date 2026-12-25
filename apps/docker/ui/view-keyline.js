// The key line in the footer (AW-03): the selected row's name, muted, then the few keys that act
// on it now, each a quiet button with its keycap and a word, which does what its key does. "? All
// keys" (index.html) ends the line and opens the card with every key. Keys that do not fit on the
// line are left to the card: the line never wraps or cuts a word.

import { el } from "./dom.js";
import { shortcutOf } from "./key-help.js";

/** @typedef {import("./key-help.js").LineEntry} LineEntry */

/**
 * @param {Document} doc
 * @param {{ root: HTMLElement, run(key: string): void }} parts `run` presses a key where the keys are.
 */
export function createKeyLine(doc, { root, run }) {
  const name = el(doc, "span", { class: "keyline-name" });
  const keys = el(doc, "span", { class: "keyline-keys" });
  root.replaceChildren(name, keys);
  let drawn = "";

  keys.addEventListener("click", (event) => {
    const button = /** @type {HTMLElement | null} */ (
      /** @type {HTMLElement} */ (event.target).closest?.("button[data-key]")
    );
    if (button) run(button.dataset.key ?? "");
  });

  /** Hide the buttons that wrapped past the line; the card lists them. */
  const clip = () => {
    const buttons = /** @type {HTMLElement[]} */ ([...keys.children]);
    for (const button of buttons) button.hidden = false;
    const top = buttons[0]?.offsetTop;
    if (top === undefined) return;
    for (const button of buttons) button.hidden = button.offsetTop > top;
  };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(clip).observe(root);

  return {
    /** Forget what is drawn, so the next `draw` words the same line again. */
    forget() {
      drawn = "";
    },
    /** Show `entries` for the row called `title` ("" when it has no name). */
    draw(/** @type {string} */ title, /** @type {LineEntry[]} */ entries) {
      // The same line again keeps its buttons, and a button that has the focus keeps it.
      const next = JSON.stringify([title, entries]);
      if (next === drawn) return;
      drawn = next;
      name.textContent = title;
      name.hidden = title === "";
      name.setAttribute("title", title);
      keys.replaceChildren(
        ...entries.map((entry) =>
          el(
            doc,
            "button",
            {
              type: "button",
              class: "desk-btn desk-btn-quiet",
              "data-key": entry.key,
              "aria-keyshortcuts": shortcutOf(entry.key),
            },
            el(doc, "kbd", { class: "desk-kbd" }, entry.cap),
            entry.word,
          ),
        ),
      );
      clip();
    },
  };
}
