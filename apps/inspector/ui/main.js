// The inspector: what the desk holds now, read-only, section by section. It uses only the public
// bridge API (and the runtime's desk.inspect.open), exactly as a community app with these grants
// would.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createInspector } from "./controller.js";
import { createView } from "./view.js";
import { label } from "./words.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange } = ctx.messages;
    /** @type {ReturnType<typeof createInspector> | undefined} */
    let app;
    const view = createView(
      document,
      {
        show: (section) => void app?.show(section),
        filter: (query) => app?.filter(query),
        exportJson: () => void app?.exportJson(),
      },
      t,
    );
    label(document, t);
    const hidden = () => document.visibilityState === "hidden";
    app = createInspector(ctx, view, {
      hidden,
      every: (ms, tick) => {
        const timer = setInterval(tick, ms);
        return () => clearInterval(timer);
      },
    });
    onChange(() => {
      label(document, t);
      app?.speak();
    });
    document.addEventListener("visibilitychange", () => {
      if (!hidden()) void app?.refresh();
    });
    await app.ready;
  },
});
