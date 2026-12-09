// desk.views: the view engine. It opens view files (view.get) and draws them with the desk's elements
// (@endue-ai/ui), live over the item index, and previews a view Eris proposes (desk.views.preview).
// It uses only the public SDK, as a community app would.
import "@endue-ai/ui";
import { defineUiApp, entriesFromItems, universalItems, universalParams } from "@endue-ai/app-sdk";
import { createEngine } from "./engine.js";
import { createPreview } from "./preview.js";
import { closeOnEscape, createScreen } from "./render.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange } = ctx.messages;
    /** @type {import("./engine.js").Engine | undefined} */
    let engine;
    /** @type {import("./preview.js").Preview | undefined} */
    let preview;
    const screen = createScreen(
      document,
      () => engine,
      () => preview,
      t,
    );
    document.title = t("title");
    onChange(() => {
      document.title = t("title");
    });
    engine = createEngine(ctx, screen, {
      readTools: { entriesFromItems, universalItems, universalParams },
    });
    preview = createPreview(ctx, engine);
    closeOnEscape(document, () => engine);
  },
});
