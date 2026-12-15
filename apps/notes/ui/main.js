// The notes app: Markdown and text files in a plain-text editor, beside a shelf of the notes in
// ~/Notes. It uses only the public SDK and bridge API, exactly as a community app would.
import {
  applyTextChange,
  defineUiApp,
  isTextChange,
  keepFiles,
  startWorker,
  textChange,
} from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createCounter } from "./counter.js";
import { createNotes } from "./notes.js";
import { createShelf } from "./shelf.js";
import { createShelfView } from "./shelf-view.js";
import { pageMarks } from "./shown.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    /** @type {ReturnType<typeof createNotes> | undefined} */
    let app;
    /** @type {ReturnType<typeof createShelf> | undefined} */
    let shelf;
    const editor = /** @type {HTMLTextAreaElement} */ (document.getElementById("note-text"));
    await ctx.messages.ready;
    const tools = createShelfView(
      document,
      {
        open: (path) => shelf?.open(path),
        create: () => shelf?.create(),
        rename: (name) => shelf?.rename(name),
        remove: () => shelf?.remove(),
        filter: (text) => shelf?.filter(text),
      },
      { text: () => editor.value, editor },
      ctx.messages,
    );
    const base = createView(
      document,
      {
        edit: (text) => {
          app?.edit(text);
          shelf?.typed();
        },
      },
      createCounter(startWorker),
      ctx.messages,
    );
    // The note on screen also shows its tools and its place on the shelf.
    /** @type {string | null} */
    let onScreen = null;
    const view = {
      ...base,
      /** @param {Parameters<typeof base.note>[0]} model */
      note(model) {
        onScreen = model?.path ?? null;
        base.note(model);
        tools.note(model !== null);
        shelf?.shown();
      },
      marks: pageMarks(document, () => onScreen),
    };
    app = createNotes(ctx, view, { keepFiles, textChange, applyTextChange, isTextChange });
    shelf = createShelf(ctx, app, app.library, tools);
    // Unsaved text in ~/Notes is written before the window goes.
    addEventListener("pagehide", () => void shelf?.flush());
    // Brought back after the desk unloaded it: the desk's requests wait until the notes are open.
    await app.ready;
    await shelf.refresh();
  },
});
