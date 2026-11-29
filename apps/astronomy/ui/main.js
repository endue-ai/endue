import "@endue-ai/ui";
import { defineUiApp } from "@endue-ai/app-sdk";
import { mountPage } from "./page.js";

defineUiApp({
  async mount({ messages }) {
    await messages.ready;
    const dispose = mountPage(document, messages);
    window.addEventListener("pagehide", dispose, { once: true });
  },
});
