// The main page's side of the dock: its command (endue.local-models.dock toggles it and answers
// { open }), dock-auto, and what the dock's page needs from this one: the built-in engines it runs
// (engines.json) and a word on the app's channel whenever the loaded models change.
import { CLOCK } from "../live/reading.js";
import { targetsOf } from "../live/sample.js";
import { DOCK_FILE, ENGINES_FILE } from "./which.js";
import { createDockAuto, createDockWindow } from "./window.js";

/** The models loaded now, on every server. @param {import("../state.js").State} s */
export const loadedCount = (s) => targetsOf(s).reduce((n, target) => n + target.models.length, 0);

/**
 * @param {any} ctx The app's context.
 * @param {import("../app.js").App} app
 * @param {{ channel: import("./which.js").Channel, clock?: import("../live/reading.js").Clock }} o
 */
export function wireDock(ctx, app, { channel, clock = CLOCK }) {
  const { S, store } = app;
  const dock = createDockWindow({
    appId: ctx.appId,
    run: (name, args) => ctx.commands.run(name, args),
    read: () => store.readJson(DOCK_FILE),
    write: (kept) => store.writeJson(DOCK_FILE, kept),
    tell: (key) => channel.post({ dock: key }),
    clock,
  });
  let auto = false;
  const automatic = createDockAuto({ on: () => auto, dock, clock });
  const autoOf = (/** @type {unknown} */ value) => {
    auto = value === true;
    automatic.loaded(loadedCount(S.get()));
  };
  void ctx.settings?.get("dock-auto").then(autoOf, () => {});
  ctx.settings?.onChange(
    (/** @type {{ key: string, value: unknown }} */ { key, value }) =>
      key === "dock-auto" && autoOf(value),
  );

  ctx.commands?.on?.("endue.local-models.dock", () => dock.toggle(loadedCount(S.get())));

  let written = "";
  const off = S.on(["models", "engines", "servers"], (s) => {
    const engines = s.engines
      .filter((e) => e.state === "ready" && !e.measuring)
      .map(({ id, alias, port, pid, state }) => ({ id, alias, port, pid, state }));
    const text = JSON.stringify(engines);
    if (text !== written) {
      written = text;
      void store.writeJson(ENGINES_FILE, { engines }).catch(() => {});
    }
    channel.post({ models: true });
    automatic.loaded(loadedCount(s));
  });
  return {
    dock,
    close() {
      off();
      automatic.close();
    },
  };
}
