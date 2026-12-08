import { defineUiApp } from "@endue-ai/app-sdk";
import { startPorts } from "./start.js";

/** The platform as the owners' readers name it. */
function platformOf() {
  const name = navigator.userAgentData?.platform ?? navigator.platform;
  if (/mac/i.test(name)) return "macos";
  return /linux/i.test(name) ? "linux" : undefined;
}

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const ports = startPorts(ctx, {
      doc: document,
      platform: platformOf(),
      clock: {
        now: () => Date.now(),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
      },
      frames: {
        request: (fn) => requestAnimationFrame(fn),
        cancel: (id) => cancelAnimationFrame(id),
      },
      context: (canvas) => canvas.getContext("2d"),
    });
    window.addEventListener("pagehide", ports.close, { once: true });
  },
});
