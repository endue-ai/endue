// desk.fleet, the control center for agents (ADR 0100, ADR 0542): Needs you first, then every run
// as a board, a list and a timeline, drawn with the public SDK as a community app would.
import { defineUiApp, fillArgs } from "@endue-ai/app-sdk";
import { attentionOf, rowsOf } from "@endue-ai/ui";
import { startFleet } from "./start.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const view = await (await fetch(new URL("../view.json", import.meta.url))).json();
    const fleet = await startFleet(ctx, {
      doc: document,
      view,
      lib: { rowsOf, attentionOf, fillArgs },
      clock: {
        now: () => Date.now(),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(/** @type {number} */ (id)),
      },
    });
    window.addEventListener("pagehide", fleet.close, { once: true });
  },
});
