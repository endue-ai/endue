// The slides app: every presentation in one viewer with a rail, notes and play mode. It uses only
// the public SDK and bridge API, exactly as a community app would.
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { offerFile, offerRecent } from "./empty.js";
import { createSlides } from "./slides.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    /** @type {ReturnType<typeof createSlides> | undefined} */
    let app;
    const view = createView(document, ctx.messages, { external: (url) => app?.external(url) });
    offerFile(document, ctx, view.status, ctx.messages.t);
    offerRecent(document, ctx, view.status);
    app = createSlides(ctx, view, { read: readBytes, startWorker, keepFiles });
  },
});
