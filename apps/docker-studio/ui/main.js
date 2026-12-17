// Docker Studio: a graphical client for the Docker engine on one surface, on the public SDK and
// bridge only, exactly as a community app would be.
import { defineUiApp } from "@endue-ai/app-sdk";
// The desk's elements: `<desk-icon>` draws the studio's icons from the set.
import "@endue-ai/ui";
import { wireCommands } from "./commands.js";
import { PAGES } from "./pages.js";
import { createStudio } from "./studio.js";

defineUiApp({
  mount(ctx) {
    const app = createStudio(ctx, document, PAGES);
    wireCommands(ctx, app);
    void app.start().then(() => {
      document.body.dataset.ready = "1";
    });
  },
});
