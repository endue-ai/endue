// The notes app: Markdown and text files in an editor, beside a shelf of the notes in ~/Notes. It uses
// only the public SDK and bridge API, exactly as a community app would.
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
import { createPictures } from "./pictures.js";
import { createPreview } from "./preview.js";
import { createShelf } from "./shelf.js";
import { createShelfView } from "./shelf-view.js";
import { pageMarks } from "./shown.js";
import { createView } from "./view.js";

// Asked for first, so that a note shows in its editor at once and not in the native field before it.
import("./editor-view.js").catch(() => {});

defineElements();

defineUiApp({
  async mount(ctx) {
    /** @type {ReturnType<typeof createNotes> | undefined} */
    let app;
    /** @type {ReturnType<typeof createShelf> | undefined} */
    let shelf;
    const editor = /** @type {HTMLTextAreaElement} */ (document.getElementById("note-text"));
    await ctx.messages.ready;
    /** The path of the note on screen. @type {string | null} */
    let onScreen = null;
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
    const preview = createPreview(
      document,
      { path: () => onScreen ?? "", text: () => editor.value, editor },
      createPictures(ctx.bridge, ctx.messages.t),
      ctx.messages,
    );
    const tools = createShelfView(
      document,
      {
        open: (path) => shelf?.open(path),
        create: () => shelf?.create(),
        rename: (name) => shelf?.rename(name),
        remove: () => shelf?.remove(),
        keep: () => shelf?.keep(),
        filter: (text) => shelf?.filter(text),
        refresh: () => shelf?.refresh(),
      },
      preview,
      base.finding,
      ctx.messages,
    );
    // The note on screen also shows its tools and its place on the shelf.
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
