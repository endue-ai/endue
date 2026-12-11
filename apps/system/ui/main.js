// endue.system: the computer itself (ADR 0470). The tested modules take the context from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createApp } from "./app.js";
import { createView, label } from "./view.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange } = ctx.messages;
    /** @type {ReturnType<typeof createApp> | undefined} */
    let app;
    const view = createView(document, (name, args) => void app?.page.run(name, args), t);
    label(document, t);
    onChange(() => label(document, t));
    app = createApp(/** @type {any} */ (ctx), view);
    await app.ready;
  },
});
