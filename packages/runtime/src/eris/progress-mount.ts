/**
 * Progress lines on the desk (JV-25, ADR 0670): the board of Eris's tasks in flight
 * (`progress-board.ts`), fed by her turns, read from the settings, the room and the person's typing,
 * drawn on her card and HUD (the veiled one, so nothing shows over a shared screen, ADR 0632), said
 * with her voice and told to the room as said first. The brain tells its plan with
 * `desk.eris.progress` (a protocol's steps may too, as the desk's own caller); routine runs the
 * person started come from routines.changed. "How far along?" is answered by `answerProgress`,
 * before a line becomes a turn, wherever the person types or speaks.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import type { Store } from "../shell/state";
import { asksFor } from "./asks";
import { erisText } from "./copy";
import { offersFor } from "./offer";
import { PROGRESS_COMMAND } from "./progress";
import { type BoardDeps, ProgressBoard } from "./progress-board";
import { progressEvery, progressPercent, progressVoice } from "./progress-settings";

/** How often the board looks again. */
const TICK_MS = 1000;

const boards = new WeakMap<Store, ProgressBoard>();

/** The desk's progress board, by its store, once Eris is mounted. */
export const progressFor = (store: Store): ProgressBoard | undefined => boards.get(store);

/** What the brain reads of `desk.eris.progress`. */
const TOOL = {
  description:
    "Tell the person how far along your task is. For a task of three or more steps, call it first with total, then after each step with done and the next step in a few words of the person's language (for example 'sorting the mail'). The desk shows it on your card with a percentage and says one short line at milestones, so do not narrate progress in your answer. Answers whether it was shown.",
  args: {
    type: "object",
    properties: {
      total: { type: "integer", minimum: 1, maximum: 100 },
      done: { type: "integer", minimum: 0, maximum: 100 },
      step: { type: "string", maxLength: 80 },
    },
    additionalProperties: false,
  },
  readOnly: true,
};

export interface ProgressParts {
  card: BoardDeps["card"];
  hud?: BoardDeps["hud"];
  speak?: BoardDeps["speak"];
  show(line: string): void;
  announce?(line: string): void;
  /** Run `run` every `ms`; answers what stops it. Timers by default. */
  every?: (ms: number, run: () => void) => () => void;
}

const timers = (ms: number, run: () => void) => {
  const id = setInterval(run, ms);
  return () => clearInterval(id);
};

type Ctx = Pick<ShellCtx, "store" | "ticker" | "wall" | "runtime" | "attention">;

export function mountProgress(
  ctx: Ctx,
  parts: ProgressParts,
): { board: ProgressBoard; dispose(): void } {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const lang = () => store.get().lang;
  const { speak } = parts;
  const board = new ProgressBoard({
    lang,
    now: () => ctx.ticker.now(),
    voice: () => progressVoice(settings),
    everyMs: () => progressEvery(settings) * 1000,
    percent: () => progressPercent(settings),
    card: parts.card,
    ...(parts.hud ? { hud: parts.hud } : {}),
    voiceFree: () => {
      const s = store.get();
      const writing = s.composer.open && s.composer.text.trim() !== "";
      return (ctx.attention?.now().voice ?? true) && !writing && s.eris.state !== "listening";
    },
    // Her question in front of the person (ADR 0621) or her offer (ADR 0625) goes first.
    waiting: () =>
      asksFor(store).asked() !== undefined || offersFor(store).pending(ctx.wall()) !== undefined,
    ...(speak
      ? {
          speak: (line: string) => {
            const speech = speak(line);
            // A line she says first, so "그땐 말하지 마" and "왜 지금 말했어?" can name it (ADR 0632).
            if (speech) ctx.attention?.spoke(line, ctx.wall());
            return speech;
          },
        }
      : {}),
    show: parts.show,
    ...(parts.announce ? { announce: parts.announce } : {}),
  });
  boards.set(store, board);
  const offs = [
    (parts.every ?? timers)(TICK_MS, () => board.tick()),
    // A desk without commands (a test's) has no tool to give.
    ctx.runtime.commands?.define(PROGRESS_COMMAND, {
      title: () => erisText(lang(), "progress.tool"),
      keywords: ["progress", "percent", "eris", "진행", "에리스"],
      owner: "desk",
      run: (args) => ({ shown: board.plan(args) }),
      agent: TOOL,
    }),
    settings.onChange?.((keys) => {
      if (keys.some((k) => k.startsWith("desk.eris.progress."))) board.tick();
    }),
  ];
  return {
    board,
    dispose: () => {
      for (const off of offs) off?.();
      board.dispose();
      if (boards.get(store) === board) boards.delete(store);
    },
  };
}

/** The routine runs the person started, followed on the desk's board. */
export function followRoutineRuns(
  ctx: Pick<ShellCtx, "store">,
  core: Pick<BridgeClient, "onEvent">,
): () => void {
  return core.onEvent((event) => {
    if (event.event !== "routines.changed" || !event.data.run) return;
    const { runId, name, state, calls, start } = event.data.run;
    progressFor(ctx.store)?.run({ runId, name, state, calls, start });
  });
}

/**
 * "How far along?" on `ctx`'s desk: her answer, shown on her card when a turn of hers runs
 * (`shown`), else for the caller to say; undefined when the line asks something else.
 */
export function answerProgress(
  ctx: Pick<ShellCtx, "store">,
  text: string,
): { line: string; shown: boolean } | undefined {
  return progressFor(ctx.store)?.asked(text);
}

/** A typed "how far along?": answered on her card or as her line; false when the line is not it. */
export function tellProgress(ctx: Pick<ShellCtx, "store" | "eris">, text: string): boolean {
  const asked = answerProgress(ctx, text);
  if (!asked) return false;
  if (!asked.shown) ctx.eris.say(asked.line);
  return true;
}
