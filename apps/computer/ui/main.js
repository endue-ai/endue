// endue.computer: Eris uses the computer (ADR 0123), through computer.* as any app with
// computer:see and computer:control would. The tested modules take the context from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { createComputer } from "./app.js";
import { createView } from "./view.js";
import { label } from "./words.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange, language } = ctx.messages;
    /** @type {ReturnType<typeof createComputer> | undefined} */
    let app;
    const view = createView(
      document,
      {
        ask: (permission) => void app?.page.ask(permission),
        openSettings: (permission) => void app?.page.openSettings(permission),
        stop: () => void app?.page.stop(),
        resume: () => void app?.page.resume(),
        find: (words) => void app?.page.find(words),
        close: () => app?.page.close(),
        addApp: (id) => void app?.page.addApp(id),
        removeApp: (id) => void app?.page.removeApp(id),
        refresh: () => void app?.page.refresh(),
        keepTo: (window) => void app?.page.keepTo(window),
        check: () => void app?.page.check(),
      },
      t,
      language,
    );
    label(document, t);
    onChange(() => label(document, t));
    // The page reads the permissions again when its window is focused or shown (#1214).
    app = createComputer(ctx, view, { window, document });
    await app.ready;
  },
});
