// API Studio: an HTTP client for building, sending and testing requests on one surface, on the
// public SDK and bridge only, exactly as a community app would be.
import { defineUiApp } from "@endue-ai/app-sdk";
// The desk's elements: `<desk-icon>` draws the studio's icons from the set.
import "@endue-ai/ui";
import { wireCommands } from "./commands.js";
import { createStudio } from "./studio.js";
import { useMessages } from "./words.js";

defineUiApp({
  mount(ctx) {
    useMessages(ctx.messages);
    const studio = createStudio(ctx, document);
    wireCommands(ctx, studio.S);
    ctx.messages.onChange(() => studio.relang());
    void studio.start().then(() => {
      document.body.dataset.ready = "1";
    });
  },
});
