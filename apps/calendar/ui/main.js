// The calendar app: iCalendar files in month, week, day and agenda views, with an event editor.
// It uses only the public SDK and bridge API, exactly as a community app would.
import { defineUiApp } from "@endue-ai/app-sdk";
import { combobox, dateField } from "@endue-ai/ui";
import { createCalendar } from "./calendar.js";
import { createConnect } from "./connect.js";
import { createConnectView } from "./connect-view.js";
import { createEditor } from "./editor.js";
import { createView } from "./view.js";
import { label } from "./words.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, language, onChange } = ctx.messages;
    /** @type {ReturnType<typeof createCalendar> | undefined} */
    let app;
    // The ways in while nothing is open (connect.js): the Mac's Calendar, a file, a new calendar.
    const connect = createConnect({
      bridge: ctx.bridge,
      commands: ctx.commands,
      t,
      draw: (model) => ways.show(model),
      connected: () => app?.reread(),
      make: () => app?.open(),
    });
    const ways = createConnectView(document, connect, t);
    ways.show(connect.model());
    const view = createView(
      document,
      {
        previous: () => app?.previous(),
        next: () => app?.next(),
        today: () => app?.today(),
        show: (mode) => app?.show(mode),
        goto: (day) => app?.goto(day),
        compose: (at) => app?.compose(at),
        edit: (id) => app?.edit(id),
        ask: () => app?.ask(),
        layer: (key) => app?.layer(key),
        empty: (empty) => {
          void connect.shown(empty);
          return ways.root;
        },
      },
      t,
    );
    const editor = createEditor(
      document,
      {
        save: (fields, scope) => app?.save(fields, scope),
        remove: (scope) => app?.remove(scope),
        close: () => app?.close(),
      },
      { t, locale: language },
    );
    // A day is picked from a month that begins as the calendar's own weeks do, a time zone from a list.
    const fields = /** @type {HTMLFormElement} */ (document.querySelector("#editor form")).elements;
    const field = (/** @type {string} */ name) =>
      /** @type {HTMLInputElement} */ (fields.namedItem(name));
    label(document, t);
    for (const name of ["startDate", "endDate"])
      dateField(field(name), { weekStart: () => app?.weekStart() });
    combobox(field("zone"));
    // The calendar draws again on its own change; the editor and the fixed words follow here.
    onChange(editor.speak);
    onChange(connect.speak);
    app = createCalendar(ctx, { ...view, editor: editor.open });
    addEventListener("pagehide", () => app?.dispose());
  },
});
