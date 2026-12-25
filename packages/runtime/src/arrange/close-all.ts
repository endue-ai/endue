/**
 * desk.windows.close-all (ADR 0999): the windows of the desktop in front close in one act, but for
 * those it is told to leave. A window with unsaved changes closes last, for it asks the person
 * first and holds up no other meanwhile; one they keep stays. The windows in the drawer, on the
 * other desktops and out of the canvas are not touched.
 */
import { windowsOf } from "../shell/actions";
import { isAway } from "../shell/close-running";
import type { ShellCtx } from "../shell/context";
import { closeWindow } from "../shell/windows";
import { windowApps } from "../surface/placed";
import { argsOf, failed, sayOf } from "./target";

export const CLOSE_ALL = "desk.windows.close-all";

const ARGS = {
  type: "object",
  properties: {
    except: {
      type: "array",
      items: { type: "string" },
      description: "The windows to leave open, by id. Without any: every window closes.",
    },
  },
  additionalProperties: false,
};

const RESULT = {
  type: "object",
  properties: {
    closed: { type: "integer", description: "How many windows closed." },
    kept: {
      type: "array",
      items: { type: "string" },
      description: "The windows whose unsaved changes the person keeps, by id: they stay open.",
    },
    away: {
      type: "array",
      items: { type: "string" },
      description:
        "The windows whose terminal still runs a program, by id: they went into the drawer with it.",
    },
  },
  required: ["closed", "kept"],
};

export function defineCloseAll(ctx: ShellCtx): () => void {
  const say = sayOf(ctx);
  const here = () => windowsOf(ctx.store.get()).map((p) => p.id);
  const unsaved = (id: string) =>
    windowApps(ctx.store.get(), id).some((key) =>
      ctx.runtime.buffers.ofWindow(key).some((buffer) => buffer.modified),
    );
  return ctx.runtime.commands.define(CLOSE_ALL, {
    title: () => say("closeAll"),
    owner: "desk",
    run: async (args) => {
      const { except = [] } = argsOf(args);
      if (!Array.isArray(except)) throw failed("except is a list of window ids");
      if (except.some((id) => !here().includes(id))) throw failed(say("notHere"));
      const all = here().filter((id) => !except.includes(id));
      if (!all.length) throw failed(say("nothingToClose"));
      const asks = new Set(all.filter(unsaved));
      for (const id of all.filter((one) => !asks.has(one))) await closeWindow(ctx, id);
      for (const id of asks) await closeWindow(ctx, id);
      const kept = here().filter((id) => all.includes(id));
      // A window with a program running went into the drawer instead, and runs on (ADR 1005).
      const away = all.filter((id) => isAway(ctx, id));
      const closed = all.length - kept.length - away.length;
      return { closed, kept, ...(away.length ? { away } : {}) };
    },
    agent: {
      description:
        'Close every window of the current desktop at once, or all but those in except, instead of one desk.windows.close after another: "close all the windows", "close everything but this one". Unsaved changes are asked about first, and a window the person keeps stays (kept). One whose terminal still runs a program goes into the drawer with it (away). Windows in the drawer, on other desktops and popped out into OS windows stay. desk.windows.reopen brings back the last one closed.',
      args: ARGS,
      result: RESULT,
    },
  });
}
