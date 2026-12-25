// The note's text. A person types in the editor component (editor-view.js), which lays out only the
// lines on screen. The native field holds the same text and selection for the rest of the page, and is
// the editor itself until the component has loaded, or where it cannot.

/** A note this long opens at its start; a shorter one with the caret at its end, to go on writing. */
const LARGE_NOTE = 1024 * 1024;

/**
 * Where the person is in a note: the caret or selection, how far it is scrolled, and the text at the
 * top of the page with how many pixels of its line are above it, which holds however long lines wrap.
 * @typedef {{ start: number, end: number, scroll: number, top?: [number, number] }} Place
 * @typedef {typeof import("./editor-view.js")} EditorModule
 */

/**
 * @param {HTMLTextAreaElement} field
 * @param {(value: string) => void} edit
 * @param {import("@endue-ai/app-sdk").AppMessages} messages the page's words, for the find bar
 * @param {() => Promise<Pick<EditorModule, "mountEditor">>} load
 */
export function createNoteEditor(field, edit, messages, load = () => import("./editor-view.js")) {
  const nativeFocus = field.focus.bind(field);
  const nativeSelection = field.setSelectionRange.bind(field);
  /** @type {ReturnType<EditorModule["mountEditor"]> | undefined} */
  let viewport;
  /** @type {string | undefined} */
  let buffer;
  let markdown = false;
  /** Where the note was to go before the component came. @type {Pick<Place, "scroll" | "top"> | undefined} */
  let waiting;

  /** The component takes over the field as it is: the person may have typed or gone elsewhere. */
  function attach(/** @type {EditorModule["mountEditor"]} */ mount) {
    const focused = field.ownerDocument.activeElement === field;
    field.dataset.viewport = "ready";
    try {
      viewport = mount(field, edit, nativeSelection, messages);
      viewport.open(markdown);
      if (waiting) viewport.place(waiting);
      if (focused) viewport.focus();
      return true;
    } catch {
      viewport?.destroy();
      viewport = undefined;
      delete field.dataset.viewport;
      if (focused) nativeFocus();
      return false;
    }
  }

  // On its way since the page began (main.js), so a note rarely shows in the native field first.
  const ready = load().then(
    (module) => attach(module.mountEditor),
    () => false,
  );

  field.focus = (options) => {
    if (viewport) viewport.focus();
    else nativeFocus(options);
  };
  field.setSelectionRange = (start, end, direction) => {
    if (
      !viewport ||
      field.selectionStart !== start ||
      field.selectionEnd !== end ||
      (start !== end && direction !== field.selectionDirection)
    ) {
      nativeSelection(start, end, direction);
    }
    viewport?.select();
  };
  field.addEventListener("input", () => edit(field.value));

  return {
    /** Whether the component is there, once that is known: finding in a note needs it. */
    ready,

    /**
     * Show the text of a note. The same note with another text keeps the caret, the scroll and undo.
     * @param {string | undefined} id
     * @param {string} value
     * @param {boolean} [asMarkdown] show its headings, links and code as what they are
     * @returns {boolean} whether the text was not there yet
     */
    show(id, value, asMarkdown = false) {
      // As a field keeps it: a file's CRLF is one line's end.
      const text = value.replace(/\r\n?/gu, "\n");
      const opened = id !== buffer;
      const restyled = asMarkdown !== markdown;
      buffer = id;
      markdown = asMarkdown;
      const changed = field.value !== text;
      if (changed) field.value = text;
      if (opened) {
        waiting = undefined;
        const caret = text.length < LARGE_NOTE ? text.length : 0;
        nativeSelection(caret, caret);
      }
      if (opened || restyled) viewport?.open(markdown);
      else if (changed) viewport?.update(text);
      return changed;
    },

    get element() {
      return viewport?.element ?? field;
    },

    /** @returns {Place} */
    where() {
      const { selectionStart: start, selectionEnd: end } = field;
      return { start, end, ...(viewport ? viewport.where() : { scroll: field.scrollTop }) };
    },

    place(/** @type {Place} */ { start, end, scroll, top }) {
      field.setSelectionRange(start, end);
      const at = top ? { scroll, top } : { scroll };
      if (viewport) viewport.place(at);
      else {
        waiting = at;
        field.scrollTop = scroll;
      }
    },

    insert(/** @type {string} */ value) {
      field.focus();
      if (viewport) viewport.insert(value);
      else {
        field.setRangeText(value, field.selectionStart, field.selectionEnd, "end");
        edit(field.value);
      }
    },

    /** Open the find bar over the text and type in it. */
    find() {
      viewport?.find();
    },

    /** Whether a key pressed elsewhere on the page asks to find. */
    finds: (/** @type {KeyboardEvent} */ event) => viewport?.finds(event) ?? false,
  };
}
