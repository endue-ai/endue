// Git Studio: a graphical Git client on one surface, on the public SDK and bridge only, exactly as a
// community app would be.
import { defineUiApp } from "@endue-ai/app-sdk";
// The desk's elements: `<desk-icon>` draws the studio's icons from the set.
import "@endue-ai/ui";
import { installFeatures } from "./features.js";
import { createStudio } from "./studio.js";

defineUiApp({
  mount(ctx) {
    installFeatures(createStudio(ctx, document), ctx);
    document.body.dataset.ready = "1";
  },
});
