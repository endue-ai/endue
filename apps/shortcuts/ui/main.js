// endue.shortcuts: the person's macOS Shortcuts for Eris (ADR 0640). The tested modules take the
// context from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createShortcuts } from "./shortcuts.js";
import { createView, label } from "./view.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange } = ctx.messages;
    /** @type {ReturnType<typeof createShortcuts> | undefined} */
    let shortcuts;
    const handlers = {
      choose: (/** @type {string} */ id, /** @type {boolean} */ on) => shortcuts?.choose(id, on),
      tier: (/** @type {string} */ id, /** @type {string} */ tier) => shortcuts?.tier(id, tier),
      phrases: (/** @type {string} */ id, /** @type {string} */ text) =>
        shortcuts?.phrases(id, text),
      standsIn: (
        /** @type {string} */ id,
        /** @type {string} */ control,
        /** @type {string} */ does,
      ) => shortcuts?.standsIn(id, control, does),
      try: (/** @type {string} */ id) => shortcuts?.try(id),
      refresh: () => shortcuts?.load(),
    };
    const view = createView(document, handlers, t);
    label(document, t);
    shortcuts = createShortcuts(/** @type {any} */ (ctx), view);
    onChange(() => {
      label(document, t);
      view.rows(shortcuts?.rows() ?? []);
    });
    await shortcuts.load();
  },
});
