// The lines over the bottom of a terminal's pane (view.js): a question (a paste of several lines,
// paste.js; a program that still runs as its terminal closes or starts again,
// session-protection.js) or a state (the program ended, or did not start), with its buttons. A
// question is asked where the person works, not in the desk's talk line, and it is always
// answered: by a button, by Escape, or with "no" when another line takes its place or its pane goes.
import { showError } from "@endue-ai/ui";

/** @typedef {{ pane: HTMLElement, note: HTMLElement | null, term: { focus(): void } }} Item */
/** What a question says now: its words, then the button in front and the one after it. */
/** @typedef {() => [words: string, first: string, second: string]} Words */

/**
 * @param {Document} doc
 * @param {import("./words.js").Say} t
 */
export function createNotes(doc, t) {
  /** The questions on screen: each one's bar, its words (a change of language says them again) and its "no". */
  /** @type {Map<Item, { bar: HTMLElement, words: Words, no(): void }>} */
  const asking = new Map();

  /** A line of question or state over the bottom of a pane, with its buttons; a failure is a panel. */
  const note = (
    /** @type {Item} */ item,
    /** @type {import("./types.js").Status} */ said,
    /** @type {Array<[string, boolean, () => void]>} */ buttons,
  ) => {
    // A question this line covers is answered "no": nobody could answer it any more.
    asking.get(item)?.no();
    item.note?.remove();
    const bar = doc.createElement("div");
    bar.className = "pane-note";
    const pressed = buttons.map(([label, primary, run]) => {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "desk-btn";
      if (primary) button.classList.add("desk-btn-primary");
      button.textContent = label;
      button.addEventListener("click", run);
      return button;
    });
    if (typeof said === "string") {
      bar.setAttribute("role", "status");
      const words = doc.createElement("span");
      words.textContent = said;
      bar.append(words, ...pressed);
    } else showError(bar, { ...said, look: "compact", actions: pressed });
    item.pane.append(bar);
    item.note = bar;
    return bar;
  };
  const unnote = (/** @type {Item} */ item) => {
    asking.get(item)?.no();
    item.note?.remove();
    item.note = null;
  };

  /**
   * A question with two answers, the one in front filled and holding the keys. Resolves with the
   * button pressed, or with null for Escape and for a question that went unanswered (its pane
   * went, or another line took its place).
   * @param {Item} item
   * @param {Words} words
   * @returns {Promise<"first" | "second" | null>}
   */
  const question = (item, words) =>
    new Promise((resolve) => {
      let open = true;
      const answer = (/** @type {"first" | "second" | null} */ pressed, focus = true) => {
        if (!open) return;
        open = false;
        asking.delete(item);
        if (item.note === bar) {
          bar.remove();
          item.note = null;
        }
        if (focus) item.term.focus();
        resolve(pressed);
      };
      const [said, first, second] = words();
      const bar = note(item, said, [
        [first, true, () => answer("first")],
        [second, false, () => answer("second")],
      ]);
      asking.set(item, { bar, words, no: () => answer(null, false) });
      bar.addEventListener("keydown", (event) => {
        if (event.key === "Escape") answer(null);
      });
      bar.querySelector("button")?.focus();
    });

  /** Several lines into a program that does not bracket pastes: paste them, or not. */
  const ask = (/** @type {Item} */ item, /** @type {number} */ lines) =>
    question(item, () => [
      t("paste.ask", { count: lines }),
      t("paste.confirm"),
      t("paste.cancel"),
    ]).then((pressed) => pressed === "first");

  /**
   * A program still runs as its terminal closes or starts again: keep it, the answer in front, or
   * end it. True only for End itself: an Enter meant for the terminal, Escape and a question
   * nobody answered all keep the program.
   * @param {Item} item
   * @param {() => [words: string, keep: string, end: string]} words
   */
  const confirmEnd = (item, words) => question(item, words).then((pressed) => pressed === "second");

  const speak = () => {
    for (const { bar, words } of asking.values()) {
      const [said, first, second] = words();
      const [line, yes, no] = [bar.querySelector("span"), ...bar.querySelectorAll("button")];
      if (line) line.textContent = said;
      if (yes) yes.textContent = first;
      if (no) no.textContent = second;
    }
  };

  return { note, unnote, ask, confirmEnd, speak };
}
