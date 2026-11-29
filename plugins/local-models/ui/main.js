// Local models: a client for the language models that run on this computer, on the public SDK and
// bridge only, exactly as a community plugin would be.
import { defineUiPlugin } from "@endue-ai/plugin-sdk";
import { createApp } from "./app.js";
import { wireCommands } from "./commands.js";
import { createLive } from "./live/live.js";
import { createPanels } from "./live/panel.js";
import { mountShell } from "./view-shell.js";

defineUiPlugin({
  mount(ctx) {
    const { messages, settings } = ctx;
    const base = createApp(ctx.bridge);
    const live = createLive(base, { surface: "main", messages, settings });
    const panels = createPanels({ live, messages });
    const app = Object.assign(base, { dnd: ctx.dnd, live, panels });
    mountShell(app, document.body);
    wireCommands(ctx, app);
    void app.start().then(() => {
      document.body.dataset.ready = "1";
      return live.start();
    });
    addEventListener("pagehide", () => {
      panels.close();
      live.close();
    });
  },
});
