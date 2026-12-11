// Local models: a client for the language models that run on this computer, on the public SDK and
// bridge only, exactly as a community app would be.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createApp } from "./app.js";
import { wireCommands } from "./commands.js";
import { createLive } from "./live/live.js";
import { createPanels } from "./live/panel.js";
import { createMeasure } from "./measure/measure.js";
import { followLanguage, useMessages } from "./say.js";
import { mountShell } from "./view-shell.js";

defineUiApp({
  mount(ctx) {
    const { messages, settings, surface } = ctx;
    useMessages(messages);
    const base = createApp(ctx.bridge, { state: ctx.state });
    // The engines' servers are named in the window's language.
    followLanguage(base.S, () => {
      if (base.S.get().servers.some((s) => s.managed)) void base.scan();
    });
    const live = createLive(base, { surface: "main", messages, settings });
    const panels = createPanels({ live, messages });
    const measure = createMeasure(base, { live, messages, show: () => surface?.show() });
    const app = Object.assign(base, { dnd: ctx.dnd, live, panels, measure });
    // Inside's candidates: while on, this window's answers ask for each step's likeliest tokens.
    const candidates = (/** @type {unknown} */ value) => base.S.set({ candidates: value === true });
    void settings.get("inside-candidates").then(candidates, () => {});
    settings.onChange(({ key, value }) => key === "inside-candidates" && candidates(value));
    mountShell(app, document.body);
    wireCommands(ctx, app);
    void app.start().then(async () => {
      document.body.dataset.ready = "1";
      await measure.start();
      await live.start();
    });
    // A run ends with its page: the engine would go on with nobody to read its answers.
    surface?.onUnload(() => measure.stop());
    addEventListener("pagehide", () => {
      void measure.close();
      panels.close();
      live.close();
    });
  },
});
