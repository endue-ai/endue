// The calendar app: iCalendar files in month, week, day and agenda views, with an event editor.
// It uses only the public SDK and bridge API, exactly as a community app would.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createCalendar } from "./calendar.js";
import { createEditor } from "./editor.js";
import { createView } from "./view.js";

defineUiApp({
  mount(ctx) {
    /** @type {ReturnType<typeof createCalendar> | undefined} */
    let app;
    const view = createView(document, {
      previous: () => app?.previous(),
      next: () => app?.next(),
      today: () => app?.today(),
      show: (mode) => app?.show(mode),
      goto: (day) => app?.goto(day),
      compose: (at) => app?.compose(at),
      edit: (id) => app?.edit(id),
      ask: () => app?.ask(),
      layer: (key) => app?.layer(key),
    });
    const editor = createEditor(document, {
      save: (fields, scope) => app?.save(fields, scope),
      remove: (scope) => app?.remove(scope),
      close: () => app?.close(),
    });
    app = createCalendar(ctx, { ...view, editor: editor.open });
    addEventListener("pagehide", () => app?.dispose());
  },
});
