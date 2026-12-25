// Social Studio: every social account the endue account connects (Instagram, Threads, X, Reddit…)
// in one window, read from the desk's index. It uses only the public SDK and bridge API, exactly
// as a community app would.
import "@endue-ai/ui";
import { defineUiApp } from "@endue-ai/app-sdk";
import { mountStudio } from "./app.js";

defineUiApp({
  async mount(ctx) {
    await mountStudio(ctx, document);
  },
});
