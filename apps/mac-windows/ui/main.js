// endue.mac-windows: the Mac's windows as live cards on the desk; a press brings the real window in
// front of the desk, and the windows' places are kept and put back. The tested modules take the
// context from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createLive } from "./live.js";
import { createView, label } from "./view.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange } = ctx.messages;
    /** @type {ReturnType<typeof createLive> | undefined} */
    let live;
    const view = createView(
      document,
      {
        press: (id) => void live?.press(id),
        keep: () => void live?.keep(),
        putBack: () => void live?.putBack(),
        allow: () => void live?.allow(),
        askOs: (permission) => void live?.askOs(permission),
      },
      t,
    );
    label(document, t);
    live = createLive(ctx, view);
    onChange(() => {
      label(document, t);
      view.cards(live?.groups() ?? [], live?.shots() ?? new Map());
    });
    // Commands from the palette: the result comes back as a notice, the page may be closed.
    const notice = (/** @type {string} */ body) =>
      ctx.bridge
        .call("ui.notify", {
          title: t("title"),
          body,
          level: "info",
          scope: { permission: "ui:notify" },
        })
        .catch(() => {});
    ctx.commands.on("endue.mac-windows.keep", async () => {
      const kept = await live?.keep();
      if (kept) void notice(kept.text);
      return kept;
    });
    ctx.commands.on("endue.mac-windows.put-back", async () => {
      const back = await live?.putBack();
      if (back) void notice(back.text);
      return back;
    });
    // Live only while the page is seen: no pictures are taken for a hidden window.
    const seen = () => (document.visibilityState === "hidden" ? live?.stop() : live?.start());
    document.addEventListener("visibilitychange", seen);
    await live.load();
    seen();
  },
});
