// The editor component over a note's text (ADR 0282, ADR 0990). It lays out only the lines on screen,
// keeps undo, finds and replaces, and shows a Markdown note's headings, links and code as what they
// are. The native field keeps the complete text and the selection for the preview, saves and the page.
import { createFinder } from "./find-bar.js";
import { markdownLook } from "./markdown-look.js";
import {
  EditorState,
  EditorView,
  history,
  keymap,
  redo,
  runScopeHandlers,
  standardKeymap,
  Transaction,
  undo,
} from "./vendor/editor/editor-component.mjs";

/** @typedef {import("./vendor/editor/editor-component.mjs").EditorView} View */

/** A new line that begins as far in as this one does before the caret: a tab stays a tab. */
const newLine = (/** @type {View} */ view) => {
  const { state } = view;
  const { from } = state.selection.main;
  const [indent] = /^\s*/u.exec(state.sliceDoc(state.doc.lineAt(from).from, from)) ?? [""];
  view.dispatch(state.replaceSelection(`\n${indent}`), {
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
};

/**
 * The editor's own keys, after the find bar's. Tab leaves it, as it leaves any field, and every chord
 * that is not here is the desk's.
 */
const KEYS = [
  { key: "Mod-z", run: undo, preventDefault: true },
  { key: "Mod-Shift-z", run: redo, preventDefault: true },
  { key: "Mod-y", mac: "Mod-Shift-z", run: redo, preventDefault: true },
  { key: "Enter", run: newLine, shift: newLine },
  ...standardKeymap,
];
/** Asked of a key pressed elsewhere on the page: whether it is the one that finds. */
const PAGE_KEYS = [{ key: "Mod-f", run: () => true, scope: "page" }];

/** What the component says to a screen reader, in the page's language at the time. */
const spoken = (/** @type {import("@endue-ai/app-sdk").AppMessages["t"]} */ t) => ({
  get "current match"() {
    return t("find.current");
  },
  get "on line"() {
    return t("find.onLine");
  },
  // The component writes the line's number in place of the $.
  get "replaced match on line $"() {
    return t("find.replacedOn", { line: "$" });
  },
  get "Selection deleted"() {
    return t("editor.deleted");
  },
});

/** The one change that makes `from` into `to`: what stands before and after it stays as it is. */
export function changeTo(/** @type {string} */ from, /** @type {string} */ to) {
  const shorter = Math.min(from.length, to.length);
  let start = 0;
  while (start < shorter && from[start] === to[start]) start += 1;
  let end = 0;
  while (end < shorter - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end += 1;
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}

/**
 * @param {HTMLTextAreaElement} field
 * @param {(value: string) => void} edit
 * @param {(start: number, end: number, direction?: "forward" | "backward" | "none") => void} nativeSelection
 * @param {import("@endue-ai/app-sdk").AppMessages} messages
 */
export function mountEditor(field, edit, nativeSelection, messages) {
  const finder = createFinder(messages);
  let pendingText = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let finishComposition;

  function syncField(/** @type {View} */ view, /** @type {boolean} */ docChanged) {
    pendingText ||= docChanged;
    if (view.compositionStarted) return;
    const value = pendingText ? view.state.doc.toString() : undefined;
    pendingText = false;
    const changed = value !== undefined && field.value !== value;
    if (changed) field.value = value;
    const range = view.state.selection.main;
    const direction = range.head < range.anchor ? "backward" : "forward";
    if (
      field.selectionStart !== range.from ||
      field.selectionEnd !== range.to ||
      (!range.empty && field.selectionDirection !== direction)
    ) {
      nativeSelection(range.from, range.to, direction);
    }
    if (changed) edit(value);
  }

  const common = [
    EditorView.lineWrapping,
    EditorView.editorAttributes.of({ class: "note-viewport" }),
    EditorState.phrases.of(spoken(messages.t)),
    history(),
    finder.extension,
    keymap.of([...finder.keys, ...KEYS, ...PAGE_KEYS]),
    EditorView.contentAttributes.of({
      "aria-labelledby": field.getAttribute("aria-labelledby") || "note-name",
      "aria-describedby": field.getAttribute("aria-describedby") || "note-detail",
      "aria-multiline": "true",
      spellcheck: "false",
    }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged || update.selectionSet) syncField(update.view, update.docChanged);
    }),
    EditorView.domEventObservers({
      compositionend(_event, view) {
        // Chromium can deliver the final DOM mutation after compositionend.
        // Keep provisional text inside the editor until it accepts or cancels the candidate.
        clearTimeout(finishComposition);
        finishComposition = setTimeout(() => {
          if (pendingText) syncField(view, false);
          // What was typed takes its look now that it stays.
          view.dispatch({});
        }, 0);
      },
    }),
  ];
  let extensions = common;
  const selection = () =>
    field.selectionDirection === "backward"
      ? { anchor: field.selectionEnd, head: field.selectionStart }
      : { anchor: field.selectionStart, head: field.selectionEnd };
  const state = () => EditorState.create({ doc: field.value, selection: selection(), extensions });
  const view = new EditorView({ state: state() });
  field.after(view.dom);

  /** Start again from the field: its text, its selection, and nothing to undo. */
  const reset = () => {
    clearTimeout(finishComposition);
    pendingText = false;
    view.setState(state());
  };

  return {
    element: view.dom,
    focus: () => view.focus(),
    destroy() {
      clearTimeout(finishComposition);
      view.destroy();
    },

    /** Another note: the field's text, seen where its caret is. */
    open(/** @type {boolean} */ markdown) {
      extensions = markdown ? [...common, markdownLook] : common;
      reset();
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head) });
    },

    /** Another text for the same note, which the field has already. */
    update(/** @type {string} */ text) {
      // Text that is still being composed has no place in the new one.
      if (view.compositionStarted) return reset();
      view.dispatch({
        changes: changeTo(view.state.doc.toString(), text),
        // Undo takes back what the person did, not what the file brought.
        annotations: Transaction.addToHistory.of(false),
      });
    },

    select() {
      const next = selection();
      const current = view.state.selection.main;
      if (next.anchor !== current.anchor || next.head !== current.head) {
        view.dispatch({ selection: next, scrollIntoView: true });
      }
    },

    insert(/** @type {string} */ value) {
      view.dispatch(view.state.replaceSelection(value), {
        scrollIntoView: true,
        userEvent: "input",
      });
    },

    find() {
      finder.open(view);
    },
    finds: (/** @type {KeyboardEvent} */ event) => runScopeHandlers(view, event, "page"),

    /** @returns {{ scroll: number, top?: [number, number] }} */
    where() {
      const scroll = view.scrollDOM.scrollTop;
      const box = view.scrollDOM.getBoundingClientRect();
      // Out of sight, nothing is laid out to measure.
      if (box.height === 0) return { scroll };
      const first = view.posAtCoords({ x: box.left, y: box.top + 1 }, false);
      const row = view.coordsAtPos(first, 1);
      return row ? { scroll, top: [first, Math.round(box.top - row.top)] } : { scroll };
    },

    place(/** @type {{ scroll: number, top?: [number, number] }} */ { scroll, top }) {
      if (top) {
        const [first, above] = top;
        const at = Math.min(first, view.state.doc.length);
        view.dispatch({ effects: EditorView.scrollIntoView(at, { y: "start", yMargin: -above }) });
        return;
      }
      view.scrollDOM.scrollTop = scroll;
      // Said to the component too, or the caret it was about to show would win.
      view.dispatch({ effects: view.scrollSnapshot() });
    },
  };
}
