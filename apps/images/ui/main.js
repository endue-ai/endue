// The images app: every still image in one viewer. It uses only the public SDK and bridge API,
// exactly as a community app would.
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { offerFile, offerRecent } from "./empty.js";
import { createImages } from "./images.js";
import { paint } from "./paint.js";
import { createView } from "./view.js";
import { bindWords } from "./words.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    bindWords(ctx.messages);
    /** @type {Record<string, (...args: unknown[]) => unknown> | undefined} */
    let app;
    const view = createView(document, (action, ...args) => app?.[action]?.(...args), { paint });
    offerFile(document, ctx, view.status);
    offerRecent(document, ctx, view.status);
    app = /** @type {Record<string, (...args: unknown[]) => unknown>} */ (
      /** @type {unknown} */ (createImages(ctx, view, { read: readBytes, startWorker, keepFiles }))
    );
  },
});
