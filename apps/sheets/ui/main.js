// The sheets app: every spreadsheet in one grid, CSV and TSV editable. It uses only the public
// SDK and bridge API, exactly as a community app would; SheetJS is vendored in ./vendor (ADR 0043).
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { offerFile, offerRecent } from "./empty.js";
import { parseInWorker } from "./parse.js";
import { createSheets } from "./sheets.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    /** @type {import("./sheets.js").Sheets | undefined} */
    let app;
    const view = createView(
      document,
      {
        edit: (r, c, text) => app?.edit(r, c, text) ?? false,
        refused: (buffer, r, c) => app?.refused(buffer, r, c),
      },
      ctx.messages,
    );
    // Undo and Redo (CT-03): the header's buttons and Mod+Z / Mod+Shift+Z outside a field being typed in.
    const [undo, redo] = ["undo", "redo"].map(
      (id) => /** @type {HTMLButtonElement} */ (document.getElementById(id)),
    );
    const sync = () => {
      const can = app?.history() ?? { undo: false, redo: false };
      undo.disabled = !can.undo;
      redo.disabled = !can.redo;
    };
    const step = (/** @type {"undo" | "redo"} */ way) => {
      app?.[way]();
      sync();
    };
    undo.addEventListener("click", () => step("undo"));
    redo.addEventListener("click", () => step("redo"));
    document.addEventListener("keydown", (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z")
        return;
      const at = /** @type {Element | null} */ (event.target);
      if (at?.closest?.("input:not([readonly]), textarea, [contenteditable]")) return;
      const way = event.shiftKey ? "redo" : "undo";
      if (!app?.history()[way]) return;
      event.preventDefault();
      step(way);
    });
    // Whatever the app draws may change what can be undone: the buttons follow each drawing.
    const drawn = new Proxy(view, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (typeof value !== "function") return value;
        return (/** @type {unknown[]} */ ...args) => {
          const result = value.apply(target, args);
          queueMicrotask(sync);
          return result;
        };
      },
    });
    offerFile(document, ctx, view.status);
    offerRecent(document, ctx, view.status);
    app = createSheets(ctx, drawn, {
      read: readBytes,
      keepFiles,
      open: (bytes, file, options) => parseInWorker(bytes, file, options, startWorker),
    });
  },
});
