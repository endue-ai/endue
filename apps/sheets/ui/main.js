// The sheets app: every spreadsheet in one grid, CSV and TSV editable. It uses only the public
// SDK and bridge API, exactly as a community app would; SheetJS is vendored in ./vendor (ADR 0043).
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { parseInWorker } from "./parse.js";
import { createSheets } from "./sheets.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  mount(ctx) {
    /** @type {import("./sheets.js").Sheets | undefined} */
    let app;
    const view = createView(document, {
      edit: (r, c, text) => app?.edit(r, c, text) ?? false,
      refused: (buffer, r, c) => app?.refused(buffer, r, c),
    });
    app = createSheets(ctx, view, {
      read: readBytes,
      keepFiles,
      open: (bytes, file, options) => parseInWorker(bytes, file, options, startWorker),
    });
  },
});
