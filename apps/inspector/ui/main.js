// The inspector: what the desk holds now, read-only, section by section. It uses only the public
// bridge API (and the runtime's desk.inspect.open), exactly as a community app with these grants
// would.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createInspector } from "./controller.js";
import { createView } from "./view.js";

defineUiApp({
  async mount(ctx) {
    /** @type {ReturnType<typeof createInspector> | undefined} */
    let app;
    const view = createView(document, {
      show: (section) => void app?.show(section),
      filter: (query) => app?.filter(query),
      exportJson: () => void app?.exportJson(),
    });
    const hidden = () => document.visibilityState === "hidden";
    app = createInspector(ctx, view, {
      hidden,
      every: (ms, tick) => {
        const timer = setInterval(tick, ms);
        return () => clearInterval(timer);
      },
    });
    document.addEventListener("visibilitychange", () => {
      if (!hidden()) void app?.refresh();
    });
    await app.ready;
  },
});
