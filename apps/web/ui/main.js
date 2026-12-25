// The web app: saved pages, web archives, link files and feeds, drawn safely in one surface.
// It uses only the public SDK and bridge API, exactly as a community app would.
import { defineUiApp, keepFiles, readBytes, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { offerFile } from "./empty.js";
import { createView } from "./view.js";
import { createWeb } from "./web.js";

defineElements();

defineUiApp({
  mount(ctx) {
    /** @type {ReturnType<typeof createWeb> | undefined} */
    let app;
    const say = (/** @type {string} */ id) => app?.say(id);
    const view = createView(
      document,
      { open: (path) => app?.open(path), external: (url) => app?.external(url), say },
      ctx.messages,
    );
    offerFile(document, ctx, (id, error) => app?.failed(id, error));
    app = createWeb(ctx, view, { read: readBytes, startWorker, keepFiles });
  },
});
