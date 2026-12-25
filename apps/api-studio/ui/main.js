// API Studio: an HTTP client for building, sending and testing requests on one surface, on the
// public SDK and bridge only, exactly as a community app would be.
import { defineUiApp } from "@endue-ai/app-sdk";
// The desk's elements: `<desk-icon>` draws the studio's icons from the set.
import "@endue-ai/ui";
import { openStudio } from "./start.js";
import { useMessages } from "./words.js";

defineUiApp({
  mount(ctx) {
    useMessages(ctx.messages);
    const { studio, ready } = openStudio(ctx, document);
    ctx.messages.onChange(() => studio.relang());
    void ready.then(() => {
      document.body.dataset.ready = "1";
    });
  },
});
