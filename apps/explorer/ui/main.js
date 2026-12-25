// The explorer app: the folders the person allows as a tree, files opened through the desk. It
// uses only the public SDK and bridge API, exactly as a community app would.
import { defineUiApp } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { createExplorer } from "./explorer.js";
import { createView } from "./view.js";
import { useMessages } from "./words.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    useMessages(ctx.messages);
    /** @type {ReturnType<typeof createExplorer> | undefined} */
    let app;
    // The tools run the app's own commands, as a key or the palette would; a failure is said
    // on the status line by the command itself.
    const own = (/** @type {string} */ id) => () => app?.command(id, {}).catch(() => {});
    const view = createView(
      document,
      {
        select: (id) => app?.select(id),
        pick: (id, mods) => app?.pick(id, mods),
        activate: (id) => app?.activate(id),
        key: (name, mods) => app?.key(name, mods),
        togglePreview: () => app?.togglePreview(),
        type: (letter) => app?.type(letter) === true,
        context: (id) => own(id)(),
        addFolder: own("endue.explorer.add-folder"),
        newFile: own("endue.explorer.new-file"),
        refresh: own("endue.explorer.refresh"),
        toggleHidden: own("endue.explorer.toggle-hidden"),
        find: {
          filter: (query) => app?.filter(query),
          below: (query) => app?.searchBelow(query)?.catch(() => {}),
          stop: () => app?.stopFind(),
          close: () => app?.closeFind(),
          openFound: (path) => app?.openFound(path),
          revealFound: (path) => app?.revealFound(path)?.catch(() => {}),
        },
      },
      ctx.dnd,
    );
    app = createExplorer(ctx, view);
    await app.start();
    window.addEventListener("pagehide", () => app?.dispose(), { once: true });
  },
});
