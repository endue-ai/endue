// API Studio: an HTTP client for building, sending and testing requests on one surface, on the
// public SDK and bridge only, exactly as a community app would be.
import { defineUiApp } from "@endue-ai/app-sdk";
import { wireCommands } from "./commands.js";
import { createStudio } from "./studio.js";

defineUiApp({
  mount(ctx) {
    const studio = createStudio(ctx, document);
    wireCommands(ctx, studio.S);
    void studio.start().then(() => {
      document.body.dataset.ready = "1";
    });
  },
});
