// Launcher: a grid of the apps a person opens by hand and a field that finds every app that opens
// on the desk, over the whole app. The public SDK and bridge API only, as a community app would.
// launcher.js holds the behaviour, model.js what is listed and in which order, view.js the DOM.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createLauncher } from "./launcher.js";
import { createView } from "./view.js";
import { label } from "./words.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange } = ctx.messages;
    /** @type {ReturnType<typeof createLauncher> | undefined} */
    let app;
    const view = createView(
      document,
      {
        type: (text) => app?.type(text),
        move: (step) => app?.move(step),
        launch: (id) => void app?.launch(id),
        close: () => app?.close(),
      },
      t,
    );
    label(document, t);
    view.status("");
    onChange(() => {
      label(document, t);
      app?.speak();
    });
    app = createLauncher(
      {
        call: (method, params) => ctx.bridge.call(method, params),
        run: (command, args) => ctx.commands.run(command, args),
        show: () => ctx.surface.show(),
        hide: () => ctx.surface.hide(),
        language: () => ctx.messages.language(),
        // Each app by its window's name in the desk's language (ADR 0808).
        names: () => ctx.commands.run("desk.apps.names", {}),
        // The official apps to get, from the build's catalog, without the network (ADR 0866).
        official: () => ctx.commands.run("desk.apps.official", {}),
        t,
      },
      view,
    );
    ctx.commands.on("endue.launcher.open", () => app?.toggle());
    ctx.commands.on("endue.launcher.close", () => app?.close());
  },
});
