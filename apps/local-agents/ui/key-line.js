// The key line in the footer: the selected row's name, muted, then the keys that act on it now,
// each a quiet button with its keycap and a word, which does what its key does. "? All keys"
// (index.html) ends the footer and opens the card with every key. Keys that do not fit on the line
// are left to the card: the line never wraps or cuts a word.

import { el } from "./dom.js";
import { shortcutOf } from "./key-help.js";

/** @typedef {import("./key-help.js").Line} Line */

/**
 * @param {Document} doc
 * @param {HTMLElement} root The footer's key line.
 * @param {(key: string) => void} run Presses a key where the keys are.
 */
export function createKeyLine(doc, root, run) {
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
    /** Show a row's line; the same line again keeps its buttons, and the focus on one. */
    draw(/** @type {Line} */ line) {
      const next = JSON.stringify(line);
      if (next === drawn) return;
      drawn = next;
      name.textContent = line.name;
      name.hidden = line.name === "";
      name.setAttribute("title", line.name);
      keys.replaceChildren(
        ...line.keys.map((key) =>
          el(
            doc,
            "button",
            {
              type: "button",
              class: "desk-btn desk-btn-quiet",
              "data-key": key.key,
              "aria-keyshortcuts": shortcutOf(key.key),
            },
            el(doc, "kbd", { class: "desk-kbd" }, key.cap),
            key.word,
          ),
        ),
      );
      clip();
    },
  };
}
