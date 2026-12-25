// endue.replay: watch again what Eris did on the computer (ADR 0831). `endue.replay.open` shows
// the window on a replay (the turn it served) or the newest; the tested modules take the context
// from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createReplay } from "./replay.js";
import { createView, label } from "./view.js";

const OPEN = "desk.apps.open";
const OPENS = { permission: "cmd:invoke", ids: [OPEN] };

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange } = ctx.messages;
    /** @type {ReturnType<typeof createReplay> | undefined} */
    let replay;
    const view = createView(
      document,
      {
        play: () => replay?.play(),
        pause: () => replay?.pause(),
        speed: (n) => replay?.speed(n),
        step: (n) => replay?.step(n),
        mask: (on) => replay?.mask(on),
        save: () => void replay?.save(),
      },
      t,
    );
    label(document, t);
    const clock = {
      now: () => performance.now(),
      every: (/** @type {number} */ ms, /** @type {() => void} */ run) => {
        const id = setInterval(run, ms);
        return () => clearInterval(id);
      },
    };
    replay = createReplay(ctx.bridge, view, t, clock);
    onChange(() => {
      label(document, t);
      replay?.show();
    });
    ctx.commands.on("endue.replay.open", async (/** @type {any} */ args) => {
      const id = typeof args?.id === "string" ? args.id : undefined;
      await ctx.bridge
        .call("cmd.invoke", { id: OPEN, args: { app: "endue.replay" }, scope: OPENS })
        .catch(() => {});
      await replay?.open(id);
      return { opened: true };
    });
    await replay.open(undefined);
  },
});
