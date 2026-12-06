// The keys card `?` and "? All keys" open: every key of where the keys are, once, under headings
// (key-help.js). Escape closes it before anything else hears that Escape, wherever the focus is (the
// list, the pane, the key line's button), and `?` again closes it too.

import { el } from "./dom.js";
import { groupsOf } from "./key-help.js";

/**
 * @typedef {import("./keys.js").ViewName} ViewName
 */

/**
 * @param {Document} doc
 * @param {{ card: HTMLElement, button: HTMLElement, title(where: ViewName): string }} parts
 */
export function createKeysCard(doc, { card, button, title }) {
  const draw = (/** @type {ViewName} */ where) =>
    card.replaceChildren(
      el(doc, "h2", {}, `Keys: ${title(where)}`),
      // The groups, in two columns where the window is wide enough (pane.css), so the card stays
      // short and clear of the toolbar.
      el(
        doc,
        "div",
        { class: "keys-groups" },
        ...groupsOf(where).map((group) =>
          el(
            doc,
            "section",
            { class: "keys-group" },
            el(doc, "h3", {}, group.title),
            el(
              doc,
              "dl",
              {},
              ...group.entries.flatMap((entry) => [
                el(doc, "dt", {}, el(doc, "kbd", {}, entry.cap)),
                el(doc, "dd", {}, entry.word),
              ]),
            ),
          ),
        ),
      ),
      el(doc, "p", { class: "desk-muted" }, "Tab moves between the list and the pane."),
    );

  const set = (/** @type {boolean} */ open, /** @type {ViewName} */ where) => {
    card.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) draw(where);
  };

  const self = {
    open: () => !card.hidden,
    toggle: (/** @type {ViewName} */ where) => set(card.hidden, where),
    /** The keys moved to another place: the open card follows them. */
    follow(/** @type {ViewName} */ where) {
      if (!card.hidden) draw(where);
    },
    /** Escape while the card is open is the card's: true when it closed it. */
    escape(/** @type {KeyboardEvent} */ event) {
      if (event.key !== "Escape" || card.hidden || event.defaultPrevented) return false;
      event.preventDefault();
      card.hidden = true;
      button.setAttribute("aria-expanded", "false");
      return true;
    },
  };
  // Keys outside the list and the pane (the header's button has the focus after a click on it).
  doc.addEventListener("keydown", (event) => void self.escape(event));
  return self;
}
