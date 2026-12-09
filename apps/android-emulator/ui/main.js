import { defineUiApp } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { mountPage } from "./page.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    await mountPage(ctx, document);
  },
});
