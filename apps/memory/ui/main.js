// endue.memory: what Eris remembers on this computer (ADR 0095), through memory.* as any app with
// memory:read and memory:write would. The tested modules take the bridge and the page's dialog
// from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createAsk } from "./ask.js";
import { createMemory } from "./controller.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    /** @type {ReturnType<typeof createMemory> | undefined} */
    let app;
    const view = createView(
      document,
      {
        filter: (f) => void app?.filter(f),
        search: (words) => void app?.search(words),
        edit: (id) => app?.edit(id),
        cancel: () => app?.cancel(),
        save: (id, text) => void app?.save(id, text),
        add: (text) => void app?.add(text),
        forget: (id) => void app?.forget(id),
        forgetAll: () => void app?.forgetAll(),
      },
      ctx.messages,
    );
    await ctx.messages.ready;
    view.words();
    app = createMemory(ctx, view, createAsk(document));
    ctx.messages.onChange(() => {
      view.words();
      void app?.words();
    });
    await app.ready;
  },
});
