/**
 * Eris follows a running request herself (ADR 0779): `desk.eris.after`, the tool she calls first
 * when a line needs one of the person's requests still running to end (its result, or the same
 * windows or files) and the person said nothing of it. It waits until that request's task ends and
 * answers how it ended and its answer; past `WAIT_MS` it answers that it still runs, so she can
 * wait again. Her task joins that request's line on the panel as she calls it (`turn.ts`), and a
 * stop of the line stops it too. The core names the requests still going by turn, and offers the
 * tool while there are any.
 */
import type { ShellCtx } from "../shell/context";
import type { Store } from "../shell/state";
import { erisText } from "./copy";
import { outcomeOf, requestOf } from "./task-results";
import type { ErisTask } from "./tasks";

export const AFTER_COMMAND = "desk.eris.after";
/** The longest one call waits: less than the core waits for a command (300 s). */
export const WAIT_MS = 240_000;
/** The most of the answer it hands back. */
const ANSWER_MAX = 600;

export const AFTER_TOOL = {
  description:
    "Wait for one of the person's requests still running to end, before you go on with this line. Call it first, alone, when this line uses what that request finds or does, or works on the same windows or files; give the request's turn as you heard it (t3). It answers how the request ended and its answer; if it says the request still runs, call it again or go on. Do not call it for requests this line does not need.",
  args: {
    type: "object",
    properties: { turn: { type: "string", minLength: 1, maxLength: 64 } },
    required: ["turn"],
    additionalProperties: false,
  },
};

export type AfterAnswer =
  | { ended: "done" | "failed" | "stopped"; answer?: string }
  | { ended: false; say: string };

/** The turn a call names; empty when it names none. */
export const turnOf = (args: unknown): string => {
  const turn = (args as { turn?: unknown } | undefined)?.turn;
  return typeof turn === "string" ? turn.trim() : "";
};

const ended = (t: ErisTask): AfterAnswer => ({
  ended: t.state === "done" ? "done" : t.state === "stopped" ? "stopped" : "failed",
  ...(t.reply ? { answer: t.reply.slice(0, ANSWER_MAX) } : {}),
});

/** What the call answers now: how the request ended, or undefined while it runs. */
export function answerNow(tasks: readonly ErisTask[], turn: string): AfterAnswer | undefined {
  const t = tasks.find((x) => x.turnId === turn);
  if (!t)
    return { ended: false, say: `No request of the person's with turn ${turn} runs now: go on.` };
  const group = requestOf(tasks, t);
  const state = outcomeOf(group);
  if (state === "running") return undefined;
  return ended({ ...(group.find((x) => x.sums) ?? t), state });
}

/** Wait for the task of turn `turn` to end, at most `ms`. */
export function waitFor(
  store: Pick<Store, "get" | "watch">,
  turn: string,
  ms = WAIT_MS,
  later: (run: () => void, ms: number) => () => void = (run, after) => {
    const timer = setTimeout(run, after);
    return () => clearTimeout(timer);
  },
): Promise<AfterAnswer> {
  const now = answerNow(store.get().erisTasks, turn);
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = (answer: AfterAnswer) => {
      off();
      cancel();
      resolve(answer);
    };
    const off = store.watch(
      (s) => answerNow(s.erisTasks, turn),
      (answer) => {
        if (answer) done(answer);
      },
    );
    const cancel = later(
      () =>
        done({
          ended: false,
          say: `Request ${turn} still runs. Call desk.eris.after again to wait more, or go on.`,
        }),
      ms,
    );
  });
}

/** `desk.eris.after` on `ctx`'s desk; answers what takes it away. */
export function mountAfter(ctx: Pick<ShellCtx, "store" | "runtime">): () => void {
  const off = ctx.runtime?.commands?.define?.(AFTER_COMMAND, {
    title: () => erisText(ctx.store.get().lang, "after.tool"),
    keywords: ["after", "wait", "then", "eris", "이어서", "끝나면", "에리스"],
    owner: "desk",
    run: (args) => {
      const turn = turnOf(args);
      if (!turn) return { ended: false, say: "Name the request's turn, as you heard it (t3)." };
      return waitFor(ctx.store, turn);
    },
    agent: AFTER_TOOL,
  });
  return () => off?.();
}
