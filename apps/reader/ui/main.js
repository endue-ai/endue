// The reader app: PDFs, e-books, comics and DjVu in one interface. It uses only the public SDK and
// bridge API, exactly as a community app would; pdf.js is vendored in ui/vendor, and RAR, 7z and
// DjVu come from the library app endue.formats through the page's import map.
import {
  byteSource,
  defineUiApp,
  keepFiles,
  offerStart,
  readBytes,
  startWorker,
} from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { loadPdfjs } from "./pdfjs.js";
import { createReader } from "./reader.js";
import { createView } from "./view.js";
import { bindWords, t } from "./words.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    bindWords(ctx.messages);
    /** @type {ReturnType<typeof createReader> | undefined} */
    let app;
    const view = createView(document, {
      reload: () => app?.reload(),
      external: (url) => app?.external(url),
      moved: (at) => app?.moved(at),
      zoomed: (zoom) => app?.zoomed(zoom),
      bookmark: (at, label) => app?.bookmark(at, label),
      note: (at, text) => app?.note(at, text),
      forget: (kind, index) => app?.forget(kind, index),
      unlock: (password) => app?.unlock(password),
    });
    app = createReader(ctx, view, {
      byteSource,
      readBytes,
      startWorker,
      keepFiles,
      pdfjs: () => loadPdfjs(startWorker),
    });
    // With no book open: the files the reader opened lately and how else to begin (ADR 0809).
    const keys = { recent: "start.recent", hints: ["start.drop", "start.eris"] };
    offerStart(document.getElementById("empty"), ctx, keys, () =>
      view.status(() => t("empty.failed")),
    );
    window.addEventListener("pagehide", () => app?.flush());
    // A file that breaks a reader halfway through drawing says so; it never ends as an uncaught error.
    window.addEventListener("unhandledrejection", (event) => {
      event.preventDefault();
      const reason =
        /** @type {{ message?: string }} */ (event.reason)?.message ?? String(event.reason);
      view.status(() => t("error.draw", { reason }));
    });
  },
});
