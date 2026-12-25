/**
 * desk.windows.put-away (issue 280): a window of the desktop in front goes into the drawer under
 * the title its title bar shows, the window in use when none is named. The drawer at the bottom
 * edge lists it and brings it back (`shell/Drawer.ts`). A window's title bar has no tool for it:
 * its window menu's Put in drawer (`desktops/window-rows.ts`), the palette, a key the person binds
 * and an agent run this command.
 */
import { CommandError } from "../commands";
import { stash, windowsOf } from "../shell/actions";
import { END_AWAY, lastAwayRunning } from "../shell/close-running";
import type { ShellCtx } from "../shell/context";
import { endAwayWindow } from "../shell/windows";
import { activeView, viewOf } from "../surface/views";
import { type ArrangeCopyKey, arrangeText } from "./copy";

export const PUT_AWAY = "desk.windows.put-away";
export { END_AWAY };

/**
 * desk.windows.end-away (ADR 1005): a window that went into the drawer with a program running
 * ends there, the one named or the last that went. It is the person's own to run, from the notice
 * that said the window went or from the palette: an agent and an app are refused, since it ends
 * programs without another question.
 */
function defineEndAway(ctx: ShellCtx, say: (key: ArrangeCopyKey) => string): () => void {
  return ctx.runtime.commands.define(END_AWAY, {
    title: () => say("endAway"),
    // Not found by "terminal": the bar's and the palette's lists for that word are the terminal's.
    keywords: ["end", "drawer", "program", "서랍", "끝내기", "프로그램"],
    owner: "desk",
    run: async (args, from) => {
      if (from.caller !== undefined && from.caller !== "desk.palette")
        throw new CommandError("failed", `${from.caller} may not end a window's programs`);
      const given = (args as { window?: unknown } | undefined)?.window;
      const window = typeof given === "string" ? given : lastAwayRunning(ctx);
      if (!window) throw new CommandError("failed", say("noneRunning"));
      try {
        return { window, closed: await endAwayWindow(ctx, window) };
      } catch (error) {
        throw new CommandError("failed", error instanceof Error ? error.message : String(error));
      }
    },
  });
}

export function defineAwayCommand(ctx: ShellCtx): () => void {
  const say = (key: ArrangeCopyKey) => arrangeText(ctx.store.get().lang, key);
  const offEnd = defineEndAway(ctx, say);
  const offAway = definePutAway(ctx, say);
  return () => {
    offEnd();
    offAway();
  };
}

function definePutAway(ctx: ShellCtx, say: (key: ArrangeCopyKey) => string): () => void {
  return ctx.runtime.commands.define(PUT_AWAY, {
    title: () => say("putAway"),
    keywords: ["put away", "drawer", "stash", "hide", "window", "서랍", "넣기", "치우기", "창"],
    owner: "desk",
    run: async (args) => {
      const given = (args as { window?: unknown } | undefined)?.window;
      const s = ctx.store.get();
      const window = typeof given === "string" ? given : s.focused;
      if (!window) throw new CommandError("failed", "say which: { window }");
      const placement = windowsOf(s).find((p) => p.id === window);
      if (!placement) throw new CommandError("failed", say("notHere"));
      const name = viewOf(ctx, activeView(ctx, placement)).title;
      await stash(ctx, window, name);
      return { window, name };
    },
    agent: {
      description:
        "Put a window of the current desktop away in the drawer under its title, the window in use when none is named: it leaves the desktop and keeps its place and panes, and the drawer brings it back. Not a close: the apps it shows are kept.",
      args: {
        type: "object",
        properties: { window: { type: "string", description: "The window, by id." } },
        additionalProperties: false,
      },
    },
  });
}
