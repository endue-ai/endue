// The data app: structured data and configuration files as a tree and raw text. It uses only the
// public SDK and bridge API, exactly as a community app would.
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createData } from "./data.js";
import { offerFile } from "./empty.js";
import { createView } from "./view.js";

defineUiApp({
  mount(ctx) {
    /** @type {ReturnType<typeof createData> | undefined} */
    let app;
    // The elements of @endue-ai/ui, <desk-edit-tier> among them: the view only sets attributes.
    defineElements();
    const view = createView(document, {
      validateWith: () => app?.validateWith(),
      cancel: () => app?.cancel(),
      begin: async (path) => (app ? app.begin(path) : ""),
      edit: (path, text) => app?.edit(path, text),
    });
    offerFile(document, ctx, view.status);
    app = createData(ctx, view, { readBytes, startWorker, keepFiles });
  },
});
