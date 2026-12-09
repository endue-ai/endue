// The small card the `?` at the end of the search field opens (AW-04): the forms the list's search
// understands, one a line with what each does (query-forms.js). The placeholder names the list;
// the syntax waits here. Escape or `?` again closes it.

import { el } from "./dom.js";
import { FORMS } from "./query-forms.js";
import { t } from "./words.js";

/**
 * @param {Document} doc
 * @param {{ card: HTMLElement, button: HTMLElement, list(): string }} parts `list`: the list shown.
 */
export function createQueryCard(doc, { card, button, list }) {
  const set = (/** @type {boolean} */ open) => {
    card.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (!open) return;
    draw();
  };
  const draw = () => {
    card.replaceChildren(
      el(doc, "h2", {}, t("toolbar.queryTitle")),
      el(
        doc,
        "dl",
        {},
        ...(FORMS[list()] ?? []).flatMap((form) => [
          el(doc, "dt", {}, el(doc, "code", {}, form.form)),
          el(doc, "dd", {}, form.says),
        ]),
      ),
    );
  };
  button.addEventListener("click", () => set(card.hidden));

  return {
    close: () => set(false),
    /** The open card's words, in the desk's language now. */
    relabel() {
      if (!card.hidden) draw();
    },
    /** Escape while the card is open is the card's: true when it closed it. */
    escape(/** @type {KeyboardEvent} */ event) {
      if (event.key !== "Escape" || card.hidden || event.defaultPrevented) return false;
      event.preventDefault();
      set(false);
      return true;
    },
  };
}
