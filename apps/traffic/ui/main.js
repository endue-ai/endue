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
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const traffic = startTraffic(ctx, {
      doc: document,
      platform: platformOf(),
      clock: {
        now: () => Date.now(),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
      },
      // The earth, one asset of the app's own (dev/make-outline.mjs); nothing leaves the desk for it.
      outline: fetch(new URL("../assets/outline.txt", import.meta.url)).then((answer) =>
        answer.text(),
      ),
      graphics: { gpu: navigator.gpu, context: (canvas, kind) => canvas.getContext(kind) },
      frame: (draw) => requestAnimationFrame(draw),
      reduced: () => motion.matches,
    });
    motion.addEventListener("change", () => traffic.stage.restyle());
    window.addEventListener("pagehide", traffic.close, { once: true });
  },
});
