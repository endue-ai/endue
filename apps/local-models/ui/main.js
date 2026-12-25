// Local models: a client for the language models that run on this computer, on the public SDK and
// bridge only, exactly as a community app would be.
import { defineUiApp } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { createApp } from "./app.js";
import { wireCommands } from "./commands.js";
import { mountDock } from "./dock/page.js";
import { channelOf, DOCK_FILE, isDock } from "./dock/which.js";
import { wireDock } from "./dock/wire.js";
import { createLive } from "./live/live.js";
import { createPanels } from "./live/panel.js";
import { CLOCK } from "./live/reading.js";
import { createMeasure } from "./measure/measure.js";
import { followLanguage, useMessages } from "./say.js";
import { createStore } from "./store.js";
import { mountShell } from "./view-shell.js";

defineUiApp({
  async mount(ctx) {
    const { messages, settings, surface } = ctx;
    useMessages(messages);
    // A further window of the app may be the dock (ADR 0531): it draws the dock and nothing else.
    const channel = channelOf();
    const read = () => createStore(ctx.bridge).readJson(DOCK_FILE);
    const which = { appId: ctx.appId, instance: ctx.instance, read, channel, clock: CLOCK };
    if (await isDock(which)) return void mountDock(ctx, { channel });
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
    const docked = wireDock(ctx, app, { channel });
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
      docked.close();
      channel.close();
    });
  },
});
