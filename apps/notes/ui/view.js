// The editor, note title, unsaved mark, counts and status. Ordinary notes use a native field.
// The large-note viewport exposes the same text, selection and shell shortcuts.

import { createNoteEditor } from "./editor.js";
import { fill } from "./words.js";

/**
 * @typedef {import("./notes.js").NoteModel} NoteModel
 * @typedef {import("./counter.js").Counter} Counter
 * @typedef {{ edit(text: string): unknown }} Actions
 */

/** How long a new note's count may take before the label says it is counting. */
const COUNTING_AFTER_MS = 300;
/** Typing counts once the keys pause, so a key in a long note waits for nothing but the text area. */
const TYPING_PAUSE_MS = 200;

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {Counter} counter counts in a worker (counter.js), never on this thread
 * @param {import("@endue-ai/app-sdk").AppMessages} messages the page's words, in the desk's language
 */
export function createView(doc, actions, counter, messages) {
  const { t } = messages;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const name = byId("note-name");
  const path = byId("note-path");
  const mark = byId("note-mark");
  const count = byId("note-count");
  const text = /** @type {HTMLTextAreaElement} */ (byId("note-text"));
  const status = byId("status");
  /** The text the label counts, and the text being counted. @type {string | undefined} */
  let counted;
  /** @type {string | undefined} */
  let asked;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let slow;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let typed;
  /** The note's name, and the counts the label shows, to say them again in another language. */
  let named = "";
  /** @type {{ words: number, characters: number } | undefined} */
  let counts;
  const showCounts = () => {
    if (counts) count.textContent = t("count.summary", counts);
  };
  const showName = () => {
    name.textContent = named || t("note.none");
  };
  fill(doc, t);
  showName();
  messages.onChange(() => {
    fill(doc, t);
    showName();
    showCounts();
  });

  /**
   * Count a text in the worker. While typing, the label keeps the last counts until the new ones
   * come; a note just shown says "Counting…" when its count takes a while.
   * @param {string} value
   * @param {boolean} fresh the text came from a file, not from typing
   */
  function updateCount(value, fresh) {
    if (value === counted || value === asked) return;
    asked = value;
    clearTimeout(slow);
    if (fresh) {
      count.textContent = "";
      counts = undefined;
      slow = setTimeout(() => {
        if (asked === value) count.textContent = t("count.counting");
      }, COUNTING_AFTER_MS);
    }
    counter.count(value).then(
      ({ words, characters }) => {
        if (asked !== value) return;
        clearTimeout(slow);
        asked = undefined;
        counted = value;
        counts = { words, characters };
        showCounts();
      },
      () => {
        // Cancelled for a newer text, which shows its own counts; or the worker stopped.
        if (asked !== value) return;
        clearTimeout(slow);
        asked = counted = counts = undefined;
        count.textContent = "";
      },
    );
  }

  /** A typed text, counted once the keys pause. Reading a long text area's value costs, so once. */
  const typing = (/** @type {string} */ value) => {
    clearTimeout(typed);
    typed = setTimeout(() => updateCount(value, false), TYPING_PAUSE_MS);
    actions.edit(value);
  };
  const editor = createNoteEditor(text, typing);
  const main = /** @type {HTMLElement} */ (doc.querySelector("main"));

  return {
    /** @param {NoteModel | null} model */
    note(model) {
      named = model ? model.name : "";
      showName();
      path.textContent = model ? model.path : "";
      mark.hidden = !model?.modified;
      text.hidden = !model;
      // Typing already put this text there: setting it again would move the caret to the end.
      const value = model ? model.text : "";
      const fresh = editor.show(model?.buffer, value);
      clearTimeout(typed);
      if (model) updateCount(value, fresh);
      else {
        counter.cancel();
        clearTimeout(slow);
        asked = counted = counts = undefined;
        count.textContent = "";
      }
    },

    /** `words`, and with `act` a button after them (Undo, CT-22). @param {string} words @param {{ label: string, run(): void }} [act] */
    status(words, act) {
      status.textContent = words;
      if (!act) return;
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "desk-btn desk-btn-quiet";
      button.textContent = act.label;
      button.addEventListener("click", () => {
        status.textContent = "";
        act.run();
      });
      status.append(" ", button);
    },

    focus() {
      if (!text.hidden) text.focus();
    },

    /** Where the caret and the scroll are, to come back to (ADR 0070). */
    where() {
      return { start: text.selectionStart, end: text.selectionEnd, scroll: editor.scroll };
    },

    /** The whole page takes drops (ADR 0119): on the note when one is open, else on the page. */
    dropTarget: doc,
    landing: () => (text.hidden ? main : editor.element),

    /** Put dropped text in at the caret, over the selection, as typing it would. */
    insert(/** @type {string} */ value) {
      if (text.hidden) return;
      editor.insert(value);
    },

    /** Put the caret and the scroll back, without taking the focus. */
    place(/** @type {{ start: number, end: number, scroll: number }} */ at) {
      text.setSelectionRange(at.start, at.end);
      editor.scroll = at.scroll;
    },
  };
}
