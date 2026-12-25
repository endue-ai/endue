/**
 * When the windows pile up, the desk offers to lay them out (ADR 0814). A while after a window
 * opens, it reads the windows in sight on the desktop in front: three or more mostly hidden behind
 * others are a pile (`pile.ts`). The person's setting says what then (`settings.ts`): a line in the
 * status line that asks, with buttons to put them side by side or leave them; the layout itself
 * with a line that offers Undo; or nothing. Side by side is desk.windows.tidy (ADR 0803); the line
 * after it offers Undo and, when the person was asked, not to be asked again.
 * A pile the person left is not offered again until it grows by two windows or a quarter of an
 * hour has passed; one that went away is forgotten. Left alone are the desk coming back (a start,
 * a profile that comes in, its places put back) and the person at an island, which lays out its
 * own windows (ADR 0800).
 */
import { RESTORE } from "../arrange/commands";
import { type ArrangeCopyKey, arrangeText } from "../arrange/copy";
import type { DesktopId } from "../modes/types";
import type { NoticeAction } from "../notify";
import type { ShellCtx } from "../shell/context";
import { TIDY } from "./commands";
import { hiddenOf, PILE } from "./pile";
import { PILING, pilingOf } from "./settings";
import { isTidied } from "./types";
import { inView } from "./windows";

/** The command the line's buttons run: `answer` is `tidy` (also with none), `leave` or `always`. */
export const PILE_COMMAND = "desk.windows.pile";
/** How long after the last window opened the pile is read: a window that opens settles first. */
export const PILE_MS = 1500;
/** How long the line shows. */
export const ASK_MS = 10_000;
/** How long a pile the person left is not offered again, unless it grows by two windows. */
export const AGAIN_MS = 15 * 60_000;
/** How long after a profile comes in the windows that open are its own. */
export const SETTLE_MS = 3000;

const PILE_ARGS = {
  type: "object",
  properties: {
    answer: {
      type: "string",
      enum: ["tidy", "leave", "always"],
      description:
        "tidy: put the windows in sight side by side; leave: leave them; always: lay them out from now on without asking.",
    },
  },
  additionalProperties: false,
};

type Answer = "tidy" | "leave" | "always";
const answerOf = (args: unknown): Answer => {
  const answer = (args as { answer?: unknown } | undefined)?.answer;
  return answer === "leave" || answer === "always" ? answer : "tidy";
};

/** Offer to lay out a pile of windows, and the command that answers; returns their end. */
export function mountPileAsk(ctx: ShellCtx): () => void {
  const { store } = ctx;
  const { commands, settings } = ctx.runtime;
  const say = (key: ArrangeCopyKey, vars?: Record<string, number>) =>
    arrangeText(store.get().lang, key, vars);
  /** Each desktop's pile last offered or laid out: how many it hid, and when. */
  const offered = new Map<DesktopId, { count: number; at: number }>();
  const known = new Set(store.get().wm.ids);
  /** The desk coming back: until its start is over, and a while after a profile comes in. */
  let begun = !ctx.started;
  let mode = store.get().modeId;
  let settles = 0;
  let dirty = store.get().wm.dirty;
  let cancel: (() => void) | undefined;

  /** Put the windows in sight side by side, and say so with Undo; `asked`: also offer to stop asking. */
  const layOut = async (asked: boolean) => {
    const count = inView(store.get()).length;
    const done = await commands.run(TIDY);
    if (!isTidied(done) || !done.windows.length) return done;
    const actions: NoticeAction[] = [
      { label: say("undo"), command: RESTORE, args: { result: done } },
    ];
    if (asked)
      actions.push({ label: say("pileAlways"), command: PILE_COMMAND, args: { answer: "always" } });
    ctx.runtime.notify({
      caller: "desk",
      title: say("pileTidied", { count }),
      actions,
      passes: ASK_MS,
    });
    return done;
  };

  const read = async (): Promise<void> => {
    cancel = undefined;
    const s = store.get();
    const piling = pilingOf(settings);
    if (piling === "off" || s.islands.away) return;
    const hidden = hiddenOf(s.wm.front, new Set(inView(s).map((p) => p.id)));
    const desktop = s.wm.here;
    if (hidden.length < PILE) {
      offered.delete(desktop);
      return;
    }
    const last = offered.get(desktop);
    const now = ctx.wall();
    if (last && hidden.length < last.count + 2 && now - last.at < AGAIN_MS) return;
    offered.set(desktop, { count: hidden.length, at: now });
    if (piling === "tidy") {
      await layOut(false);
      return;
    }
    ctx.runtime.notify({
      caller: "desk",
      title: say("pileAsk", { count: hidden.length }),
      actions: [
        { label: say("pileTidy"), command: PILE_COMMAND, args: { answer: "tidy" } },
        { label: say("pileLeave"), command: PILE_COMMAND, args: { answer: "leave" } },
      ],
      passes: ASK_MS,
    });
  };

  const watch = (): void => {
    const s = store.get();
    if (s.modeId !== mode && begun) settles = ctx.wall() + SETTLE_MS;
    mode = s.modeId;
    // The session's moves dropped: the profile's places are back, and so are its windows.
    const back = !begun || ctx.wall() < settles || (dirty && !s.wm.dirty);
    dirty = s.wm.dirty;
    const ids = new Set(s.wm.ids);
    const fresh = [...ids].filter((id) => !known.has(id));
    for (const id of known) if (!ids.has(id)) known.delete(id);
    for (const id of fresh) known.add(id);
    if (!fresh.length || back) return;
    cancel?.();
    cancel = ctx.ticker.after(PILE_MS, () => void read().catch(() => undefined));
  };

  void ctx.started?.then(() => {
    begun = true;
  });
  const offs = [
    commands.define(PILE_COMMAND, {
      title: () => say("pile"),
      owner: "desk",
      argsSchema: PILE_ARGS,
      run: async (args) => {
        const answer = answerOf(args);
        if (answer === "leave") return { left: true };
        if (answer === "always") {
          settings.set(PILING, "tidy");
          return { piling: "tidy" };
        }
        return layOut(pilingOf(settings) === "ask");
      },
    }),
    store.watch((s) => [s.wm.ids, s.modeId, s.wm.dirty], watch),
  ];
  return () => {
    cancel?.();
    for (const off of offs) off();
  };
}
