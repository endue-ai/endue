/**
 * desk.islands.close and desk.islands.reopen (ADR 0802): the windows of an island her work is done
 * with close on a word, and what she closed comes back. For keys, the talk line and Eris, who
 * closes windows herself when she judges her work no longer needs them; the words a person says
 * for them are the desk's table's (`keywords/windows.json`).
 */
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import { closeSpare, reopen } from "./close";
import { islandsText } from "./copy";
import { islandsOf } from "./model";
import { windowName } from "./names";

export const CLOSE = "desk.islands.close";
export const REOPEN = "desk.islands.reopen";

const ISLAND = {
  type: "integer",
  minimum: 1,
  description:
    "The number of the request whose island is meant, as the task list numbers it. Without one: every island.",
};
const CLOSE_ARGS = {
  type: "object",
  properties: {
    island: ISLAND,
    all: {
      type: "boolean",
      description:
        "Close every window the work opened there, not only those it only looked at. Windows the person used, moved or pinned and windows with unsaved changes stay either way.",
    },
  },
  additionalProperties: false,
};
const REOPEN_ARGS = { type: "object", properties: { island: ISLAND }, additionalProperties: false };

/** The two commands; returns their end. */
export function defineClosingCommands(ctx: ShellCtx): () => void {
  const { commands } = ctx.runtime;
  const say = (key: Parameters<typeof islandsText>[1]) => islandsText(ctx.store.get().lang, key);
  /** The line of the island numbered `n`; undefined for every island. */
  const lineOf = (n: unknown): number | undefined => {
    if (typeof n !== "number") return undefined;
    const all = islandsOf(ctx.store.get(), ctx.tr, ctx.ticker.now(), (id) => windowName(ctx, id));
    const island = all.find((i) => i.n === n);
    if (!island) throw new CommandError("failed", say("none"));
    return island.line;
  };
  const offs = [
    commands.define(CLOSE, {
      title: () => say("close"),
      owner: "desk",
      run: async (args) => {
        const { island, all } = (args ?? {}) as { island?: unknown; all?: unknown };
        const closed = await closeSpare(ctx, lineOf(island), all === true);
        if (!closed.length) throw new CommandError("failed", say("noSpare"));
        return { closed: closed.map((c) => ({ window: c.id, title: c.title })) };
      },
      agent: {
        description:
          "Close the windows of a work island that the work no longer needs: those Eris's tools opened and only looked at, once that part of the work is done. With `all`, every window the work opened there. Windows the person used, moved, pinned or reopened and windows with unsaved changes always stay. Use it when the person asks to close the used windows, or when your work is done with the windows it opened. desk.islands.reopen brings them back.",
        args: CLOSE_ARGS,
      },
    }),
    commands.define(REOPEN, {
      title: () => say("reopenAll"),
      owner: "desk",
      run: async (args) => {
        const { island } = (args ?? {}) as { island?: unknown };
        const back = await reopen(ctx, lineOf(island));
        if (!back.length) throw new CommandError("failed", say("noClosed"));
        return { windows: back };
      },
      agent: {
        description:
          "Bring back the windows Eris closed in a work island once her work was done with them. Each comes back in its island, which comes into sight, and stays open from then on.",
        args: REOPEN_ARGS,
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
