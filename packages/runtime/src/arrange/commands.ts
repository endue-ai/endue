/**
 * desk.windows.*: tile, cascade, spread and restore as the desk's own commands (ADR 0017, 0116), so
 * keys, the palette, the rail's Arrange button and Eris run the same thing. The window manager arranges
 * and keeps what each arrangement replaced (crates/desk-wm `Arranger`, #83); tile and cascade name
 * restore-arrangement as their undo: each is one step on the desk's undo stack (ADR 0077). Restore
 * puts back the latest of the desktop in front, the window manager's or the desk's own tidying
 * (`tidy/log.ts`, ADR 0803), whichever came last. The
 * spread is the compositor's to draw (#54, ADR 0161): its command asks the window manager's host,
 * and the window picked in it takes the focus through desk.windows.focus. desk.windows.close closes
 * a window of the desktop in front, or one out of the canvas, by id, asking about unsaved changes
 * first: the shell runs it when the person closes the OS window a window popped out into (issue 235).
 */
import { CommandError } from "../commands";
import { type Ctx, desktopsOf, edit, windowsOf } from "../shell/actions";
import { isAway } from "../shell/close-running";
import { closeWindow, focusTab } from "../shell/windows";
import { outWindows } from "../surface/placed";
import { keep, putBack } from "../tidy/log";
import type { Arranged } from "../wm/types";
import { type ArrangeCopyKey, arrangeText } from "./copy";
import { openWindow } from "./focus-open";

export const TILE = "desk.windows.tile";
export const CASCADE = "desk.windows.cascade";
export const SPREAD = "desk.windows.spread";
export const FOCUS = "desk.windows.focus";
export const CLOSE = "desk.windows.close";
export const RESTORE = "desk.windows.restore-arrangement";

type Kind = Arranged["kind"];

const NO_ARGS = { type: "object", properties: {}, additionalProperties: false };
const WINDOW_ARGS = {
  type: "object",
  properties: { window: { type: "string", description: "The window, by id." } },
  required: ["window"],
  additionalProperties: false,
};
const KEPT = {
  type: "object",
  properties: {
    id: { type: "string" },
    x: { type: "number" },
    y: { type: "number" },
    w: { type: "number" },
    h: { type: "number" },
  },
  required: ["id", "x", "y", "w", "h"],
};
const ARRANGED = {
  type: "object",
  description: "What the arrangement replaced: undo hands it to desk.windows.restore-arrangement.",
  properties: {
    desktop: { type: "string", description: "The desktop arranged, by id." },
    entry: { type: "string" },
    kind: { type: "string", enum: ["tile", "cascade"] },
    windows: { type: "array", items: KEPT },
  },
  required: ["desktop", "entry", "kind", "windows"],
};
/** What restore takes back: a tile or cascade, or a tidying of the desk's own (ADR 0803). */
const PUT_BACK = {
  ...ARRANGED,
  properties: {
    ...ARRANGED.properties,
    kind: { type: "string", enum: ["tile", "cascade", "tidy", "feature", "room"] },
    away: {
      type: "array",
      items: { type: "string" },
      description: "The windows it put in the drawer, by id.",
    },
  },
};
/**
 * Restore's args: none from the rail, keys, the palette or an agent; from cmd.undo, the
 * arrangement's own `{ args, result }` (ADR 0077). The core checks an undo's args against these
 * as it checks any invocation's, so they name both, or no tile or cascade could be undone (#163).
 */
const RESTORE_ARGS = {
  type: "object",
  properties: {
    args: { type: "object", description: "The args the arrangement ran with." },
    result: {
      ...PUT_BACK,
      description: "The arrangement to put back, as the command that made it answered it.",
    },
  },
  additionalProperties: false,
};

/**
 * Who may run what: the arranging commands with their schemas for agents (ADR 0088). Their words,
 * in the desk's six languages, are the keyword table's (`keywords/windows.json`, ADR 0495).
 */
const ARRANGE: Record<Kind, { id: string; title: ArrangeCopyKey; does: string }> = {
  tile: {
    id: TILE,
    title: "tile",
    does: "Lay every normal window on the current desktop out in a grid that fills the screen.",
  },
  cascade: {
    id: CASCADE,
    title: "cascade",
    does: "Stack every normal window on the current desktop diagonally from the top left, all the same size, the focused one on top.",
  },
};

const isArranged = (value: unknown): value is Arranged =>
  typeof value === "object" && value !== null && typeof (value as Arranged).entry === "string";

/**
 * The desk's arranging commands. `keys(id)` gives the keyboard to window `id` once it is focused,
 * when it shows the shell's own view (an app's surface takes the keys itself).
 */
export function defineArrangeCommands(ctx: Ctx, keys?: (window: string) => void): () => void {
  const { commands } = ctx.runtime;
  const say = (key: ArrangeCopyKey) => arrangeText(ctx.store.get().lang, key);
  const offs = (Object.keys(ARRANGE) as Kind[]).map((kind) => {
    const spec = ARRANGE[kind];
    return commands.define(spec.id, {
      title: () => say(spec.title),
      owner: "desk",
      undo: RESTORE,
      run: async (): Promise<Arranged> => {
        const [done] = await edit(ctx, { op: "arrange", kind, now: Math.round(ctx.wall()) });
        if (!isArranged(done)) throw new CommandError("failed", say("nothingToArrange"));
        // The desk's own tidying is put back in the order it happened with these (ADR 0803).
        keep(ctx.store, { desktop: done.desktop, entry: done.entry, kind });
        return done;
      },
      agent: {
        description: `${spec.does} Floating and pinned windows stay where they are. One undoable step: desk.windows.restore-arrangement puts the windows back.`,
        args: NO_ARGS,
        result: ARRANGED,
      },
    });
  });
  offs.push(
    commands.define(RESTORE, {
      title: () => say("restore"),
      owner: "desk",
      run: async (args) => {
        // cmd.undo hands the inverse { args, result } of the arrangement it undoes.
        const result = (args as { result?: unknown } | undefined)?.result;
        // The latest is the desk's own tidying, or the one named is: put back here (ADR 0803).
        const tidied = await putBack(ctx, result);
        if (tidied) return tidied;
        const named = isArranged(result);
        const [done] = await edit(ctx, {
          op: "restore-arrangement",
          ...(named ? { from: result } : {}),
        });
        if (done) return done;
        if (named) return { windows: 0 };
        throw new CommandError("failed", say("nothingToRestore"));
      },
      agent: {
        description:
          'Put the windows of the current desktop back as they were before the last tile, cascade, tidy, only-these (desk.windows.feature) or make-room: each window where it was, and the windows put in the drawer out again. Use it for "as before". Takes no args; the desk\'s undo passes the arrangement it undoes.',
        args: RESTORE_ARGS,
      },
    }),
    commands.define(SPREAD, {
      title: () => say("spread"),
      owner: "desk",
      run: () => ctx.wm.run({ op: "spread" }),
      agent: {
        description:
          "Spread every window on the current desktop out so the person can pick one; running it again closes the spread.",
        args: NO_ARGS,
      },
    }),
    commands.define(FOCUS, {
      title: () => say("focus"),
      owner: "desk",
      run: async (args) => {
        const asked = (args as { window?: unknown } | undefined)?.window;
        if (typeof asked !== "string") throw new CommandError("failed", "say which: { window }");
        let window: string = asked;
        // A window out of the canvas (issue 235) is in use and its OS window comes to the front:
        // the compositor's shell raises it once the desk says so.
        if (outWindows(ctx.store.get()).some((p) => p.id === window)) {
          await edit(ctx, { op: "focus", window });
          return { window };
        }
        // A window of another desktop (the palette's Windows group, #304): that desktop first.
        const s = ctx.store.get();
        let opened = false;
        if (!windowsOf(s).some((p) => p.id === window)) {
          const named = window;
          const there = desktopsOf(s).find((d) => windowsOf(s, d.id).some((p) => p.id === named));
          if (there) await edit(ctx, { op: "switch-to", desktop: there.id });
          else {
            // Open nowhere: an agent's, a space's or an app's window opens first (ADR 0770).
            const shown = await openWindow(ctx, window);
            if (!shown) throw new CommandError("failed", say("notHere"));
            [window, opened] = [shown, true];
          }
        }
        // Wholly in sight first (the canvas pans when it has to), then the keys.
        await edit(ctx, { op: "reveal", id: window });
        await focusTab(ctx, window);
        if (!ctx.runtime.shortcuts.focused) keys?.(window);
        return opened ? { window, opened } : { window };
      },
      agent: {
        description:
          "Bring a window wholly into sight, switching to its desktop first when it is on another and panning the canvas when it has to, and give it the keys: what picking a window in the spread or the palette's Windows group does. A window out of the canvas (out in desk.windows.list) comes to the front in its OS window. A window open nowhere opens first (opened: true) when its id names one the desk opens: an agent program's screen (local:claude, local:codex), an endue agent's or space's window (endue-agent:<id>, endue-space:<id>) or an app's (app:<id>). Sending a message to an agent needs no window: use the agent tools.",
        args: WINDOW_ARGS,
      },
    }),
    commands.define(CLOSE, {
      title: () => say("close"),
      owner: "desk",
      run: async (args) => {
        const window = (args as { window?: unknown } | undefined)?.window;
        if (typeof window !== "string") throw new CommandError("failed", "say which: { window }");
        // A window of the desktop in front, or one out of the canvas in an OS window (issue 235).
        const here = () =>
          [...windowsOf(ctx.store.get()), ...outWindows(ctx.store.get())].some(
            (p) => p.id === window,
          );
        if (!here()) throw new CommandError("failed", say("notHere"));
        await closeWindow(ctx, window);
        // A window with a program running went into the drawer instead, and runs on (ADR 1005).
        const away = isAway(ctx, window);
        // The person may keep a window whose unsaved changes they were asked about.
        return { window, closed: !here() && !away, ...(away ? { away } : {}) };
      },
      agent: {
        description:
          "Close a window of the current desktop by id: the apps it shows unmount for the session. Unsaved changes in them are asked about first, and the window stays when the person keeps them (closed: false). A window whose terminal still runs a program is not closed: it goes into the drawer with the program running (closed: false, away: true), and desk.windows.bring-back brings it back.",
        args: WINDOW_ARGS,
      },
    }),
  );
  return () => {
    for (const off of offs) off();
  };
}
