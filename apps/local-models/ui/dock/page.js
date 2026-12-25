// The dock's page: the app's window whose instance is the dock's. It finds the servers itself, reads
// the built-in engines the main page started from engines.json, takes the readings as the surface
// "dock" (slower while nothing answers, none with no model loaded), and sizes its window to its
// header and first five rows as drawn.
// The main page tells it, over the app's channel, when models load or unload.
import { createApp } from "../app.js";
import { createLive } from "../live/live.js";
import { targetsOf } from "../live/sample.js";
import { systemMemory } from "../memory.js";
import { dockActions } from "./actions.js";
import { createDock } from "./dock.js";
import { ENGINES_FILE } from "./which.js";
import { frameFor, MOST_ROWS, sizeFor } from "./window.js";

/**
 * @param {any} ctx The app's context.
 * @param {{ channel: import("./which.js").Channel, root?: HTMLElement }} o
 */
export function mountDock(ctx, { channel, root = document.body }) {
  const { messages, settings } = ctx;
  const base = createApp(ctx.bridge, {});
  const live = createLive(base, { surface: "dock", messages, settings });
  const app = Object.assign(base, { live });
  const { S } = app;
  const run = (/** @type {string} */ name, /** @type {any} */ args) => ctx.commands.run(name, args);

  async function refresh() {
    const kept = await app.store.readJson(ENGINES_FILE).catch(() => undefined);
    S.set({ engines: Array.isArray(kept?.engines) ? kept.engines : [] });
    await app.reloadServers();
  }

  /** The window's height last asked for. */
  let asked = 0;
  const dock = createDock({
    live,
    messages,
    total: () => S.get().memory?.total,
    ...dockActions(app, { run, refresh }),
    rows(count) {
      // The header and the first five rows as drawn, which a long name or a warning makes taller.
      const parts = [
        dock.el.querySelector(".lm-dock-title"),
        ...dock.el.querySelectorAll(".lm-dock-row"),
      ];
      const drawn = parts
        .slice(0, 1 + MOST_ROWS)
        .reduce((sum, part) => sum + (part?.getBoundingClientRect().height ?? 0), 0);
      const size = count && drawn ? frameFor(drawn) : sizeFor(count);
      if (Math.abs(size.h - asked) < 2) return;
      asked = size.h;
      void run("desk.windows.resize", { window: ctx.instance, ...size }).catch(() => {});
    },
  });
  // With no model loaded there is nothing to read: no rows, no sample.
  S.on(["models", "engines", "servers"], (s) => {
    if (!targetsOf(s).length) dock.clear();
  });
  channel.onmessage = (e) => {
    if (e.data?.models) void refresh();
  };
  root.classList.add("lm-dock-page");
  root.replaceChildren(dock.el);
  void (async () => {
    const memory = await systemMemory((c, a) => app.local.procs.run(c, a)).catch(() => undefined);
    S.set({ memory });
    await refresh();
    document.body.dataset.ready = "1";
    await live.start();
  })();
  addEventListener("pagehide", () => {
    dock.close();
    live.close();
    channel.close();
  });
  return { app, dock };
}
