// The docs app: every word-processor document in one page view. It uses only the public SDK and
// bridge API, exactly as a community app would.
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createDocs } from "./docs.js";
import { offerFile } from "./view/empty.js";
import { createView } from "./view/view.js";

defineElements();

defineUiApp({
  mount(ctx) {
    /** @type {ReturnType<typeof createDocs> | undefined} */
    let app;
    const view = createView(document, { external: (url) => app?.external(url) });
    offerFile(document, ctx, view.status);
    app = createDocs(ctx, view, { read: readBytes, startWorker, keepFiles });
  },
});
