import { defineUiApp } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { startUsage } from "./start.js";
import { channelOf } from "./strip.js";

defineElements();
defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const usage = await startUsage(ctx, {
      doc: document,
      clock: {
        now: () => Date.now(),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
      },
      frames: {
        request: (fn) => requestAnimationFrame(fn),
        cancel: (id) => cancelAnimationFrame(id),
      },
      channel: channelOf(),
      prices: async () => (await fetch(new URL("./prices.json", import.meta.url))).json(),
    });
    window.addEventListener("pagehide", usage.close, { once: true });
  },
});
