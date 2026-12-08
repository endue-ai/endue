import { defineUiApp } from "@endue-ai/app-sdk";
import { startTraffic } from "./start.js";

/** The platform as the readers name it. */
function platformOf() {
  const name = navigator.userAgentData?.platform ?? navigator.platform;
  if (/mac/i.test(name)) return "macos";
  return /linux/i.test(name) ? "linux" : undefined;
}

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const traffic = startTraffic(ctx, {
      doc: document,
      platform: platformOf(),
      clock: {
        now: () => Date.now(),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
      },
    });
    window.addEventListener("pagehide", traffic.close, { once: true });
  },
});
