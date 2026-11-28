import "@endue-ai/ui";
import { defineUiPlugin } from "@endue-ai/plugin-sdk";
import { mountPage } from "./page.js";

defineUiPlugin({
  async mount({ messages }) {
    await messages.ready;
    const dispose = mountPage(document, messages);
    window.addEventListener("pagehide", dispose, { once: true });
  },
});
