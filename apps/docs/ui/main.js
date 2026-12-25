// The docs app: every word-processor document in one page view. It uses only the public SDK and
// bridge API, exactly as a community app would.
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createDocs } from "./docs.js";
import { offerFile, offerRecent } from "./view/empty.js";
import { pagesShown } from "./view/shown.js";
import { createView } from "./view/view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    /** @type {ReturnType<typeof createDocs> | undefined} */
    let app;
    const view = createView(document, ctx.messages, { external: (url) => app?.external(url) });
    offerFile(document, ctx, view.status, ctx.messages.t);
    offerRecent(document, ctx, view.status);
    const pages = pagesShown(document);
    app = createDocs(ctx, { ...view, pages }, { read: readBytes, startWorker, keepFiles });
  },
});
