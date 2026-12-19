// The archives app: every archive, package and disk image in one browser, with a preview and safe
// extraction. It uses only the public SDK and bridge API, exactly as a community app would; RAR,
// disk images, DMGs, SquashFS, WIM and 7z come from the library app endue.formats.
import { byteSource, defineUiApp, keepFiles, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createArchives } from "./archives.js";
import { offerFile, offerRecent } from "./empty.js";
import { createView } from "./view.js";
import { bindWords } from "./words.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    bindWords(ctx.messages);
    /** @type {ReturnType<typeof createArchives> | undefined} */
    let app;
    const view = createView(document, {
      select: (id) => app?.select(id),
      toggle: (id) => app?.toggle(id),
      open: (id) => app?.open(id),
      up: () => app?.up(),
      sort: (by) => app?.sort(by),
      filter: (text) => app?.filter(text),
      mark: (id) => app?.mark(id),
      extract: (which) => app?.extract(which),
      stop: () => app?.stop(),
    });
    offerFile(document, ctx, view.status);
    offerRecent(document, ctx, view.status);
    app = createArchives(ctx, view, { byteSource, startWorker, keepFiles });
  },
});
