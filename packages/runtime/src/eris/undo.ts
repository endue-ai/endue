/**
 * Undo what she just did (JV-19, ADR 0655). `desk.eris.undo` asks the core to take back her last
 * request as one group (brain.undo) and says what she undid and, by name, what cannot be undone;
 * `desk.eris.redo` does it again; `desk.eris.acts` says what she did for her last request and which
 * acts can be undone (brain.acts). A protocol run's requests, while still her newest, are one
 * (issue 1395). Typed on the talk line, spoken to her or run from Search Desk, with or without a brain.
 * `{ quiet: true }` returns the line without saying it, for her voice turn; `{ turn }` takes back
 * what that turn of hers did, as its card's Undo asks (ADR 0892).
 * An undo that took something back counts as `request.undone` (ADR 0665).
 */
import type {
  BrainAct,
  BrainActsResult,
  BrainUndoResult,
  BridgeClient,
  BridgeEvent,
  Language,
} from "@endue-ai/bridge";
import { countMetric } from "../metrics/count";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { herVoice } from "./her-voice";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";
import { keptRun, LISTED, ledgerOf, onTop, type RunActs } from "./protocol-acts";
import type { TalkDeps } from "./talk-types";
import { HER_ACTS, REDO_HERS, UNDO_HERS, undoIntent } from "./undo-intent";

export { HER_ACTS, REDO_HERS, UNDO_HERS } from "./undo-intent";

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "wall">;
type Core = Pick<BridgeClient, "call" | "onEvent">;
type Key = Parameters<typeof erisText>[1];

/** How long she waits for the inverses she started to answer. */
const ANSWER_MS = 5000;
/** The most acts named in one line. */
const NAMED = 6;

export interface UndoOptions {
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
}

const list = (lang: Language, items: string[]) => {
  const names = [...new Set(items)];
  const shown = names.slice(0, NAMED).join(", ");
  const more = names.length - NAMED;
  return more > 0 ? `${shown} ${erisText(lang, "undo.more", { count: more })}` : shown;
};

/** What an undo (or a redo) did, in her words. */
export function undoLine(lang: Language, result: BrainUndoResult, redo: boolean): string {
  const t = (key: Key, params?: Record<string, string | number>) => erisText(lang, key, params);
  if (!result.request) return t(redo ? "undo.nothingRedo" : "undo.nothing");
  if (result.after?.length) return t("undo.after", { what: list(lang, result.after) });
  const parts: string[] = [];
  if (result.done.length > 0)
    parts.push(t(redo ? "undo.redone" : "undo.done", { what: list(lang, result.done) }));
  if (result.error) parts.push(t("undo.failed", { why: result.error }));
  if (result.kept.length > 0) parts.push(t("undo.kept", { what: list(lang, result.kept) }));
  return parts.length > 0 ? parts.join(" ") : t(redo ? "undo.nothingRedo" : "undo.nothing");
}

const marked = (lang: Language, act: BrainAct) =>
  act.undo === "nothing" ? act.title : erisText(lang, `undo.act.${act.undo}`, { title: act.title });

/**
 * What she did for her last request, and which acts can be undone; for a protocol run still on top
 * (`run`), every act of its requests in the order they ran, under its phrase (issue 1395).
 */
export function actsLine(lang: Language, result: BrainActsResult, run?: RunActs): string {
  const last = result.requests[0];
  const mine = run ? result.requests.slice(0, run.requests.length).reverse() : last ? [last] : [];
  const acts = mine.flatMap((r) => r.acts);
  if (!last || acts.length === 0) return erisText(lang, "undo.actsNone");
  const what = list(
    lang,
    acts.map((act) => marked(lang, act)),
  );
  return erisText(lang, "undo.acts", { request: run?.phrase ?? last.request, what });
}

/** The line a halt adds for the stopped requests' acts that can be undone; null when none. */
export function haltUndoLine(lang: Language, result: BrainActsResult): string | null {
  const stopped = result.requests.filter((r) => r.stopped);
  const can = stopped.flatMap((r) => r.acts.filter((a) => a.undo === "can").map((a) => a.title));
  return can.length > 0 ? erisText(lang, "undo.halted", { what: list(lang, can) }) : null;
}

/** Wait for the answers of `ids` (cmd.answered); the failures' messages. */
function answers(core: Core, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return new Promise((settle) => {
    const left = new Set(ids);
    const failed: string[] = [];
    const done = () => {
      off();
      clearTimeout(timer);
      settle(failed);
    };
    const off = core.onEvent((event: BridgeEvent) => {
      if (event.event !== "cmd.answered" || !left.has(event.data.invocationId)) return;
      left.delete(event.data.invocationId);
      if (!event.data.ok && event.data.error) failed.push(event.data.error.message);
      if (left.size === 0) done();
    });
    const timer = setTimeout(done, ANSWER_MS);
  });
}

export function mountUndo(ctx: Ctx, core: Core, options: UndoOptions = {}): () => void {
  const { store, runtime } = ctx;
  const commands = runtime.commands;
  const lang = (): Language => store.get().lang;
  const speak = options.speak ?? herVoice(ctx);
  const aloud = voiceIf(() => mannerOf(store.get()).voice, speak);
  const say = (line: string, args: unknown) => {
    if ((args as { quiet?: boolean } | undefined)?.quiet) return;
    ctx.eris.say(line);
    aloud(line, lang());
  };

  /** The last protocol run, while its requests are still her newest (issue 1395). */
  const runOnTop = async (): Promise<{ run?: RunActs; listed?: BrainActsResult }> => {
    const run = keptRun(store);
    if (!run) return {};
    const listed = ledgerOf(
      await core.call("brain.acts", { limit: LISTED }).catch(() => undefined),
    );
    return listed && onTop(run, listed) ? { run, listed } : listed ? { listed } : {};
  };

  const undo = async (redo: boolean, args: unknown) => {
    const { turn } = (args ?? {}) as { turn?: unknown };
    const turnId = typeof turn === "string" && turn ? turn : undefined;
    // A protocol run's requests go back, or come again, as one.
    const { run } = turnId ? {} : await runOnTop();
    const params = {
      ...(redo ? { redo: true } : {}),
      ...(turnId ? { turnId } : run ? { requests: run.requests.length } : {}),
    };
    const result = await core.call("brain.undo", params);
    // A request taken back counts against her (ADR 0665: undone over done).
    if (!redo && result.done.length > 0) countMetric(ctx, "request.undone");
    const failed = await answers(core, result.invocations ?? []);
    const error = [result.error, ...failed].filter(Boolean).join("; ");
    const said = undoLine(lang(), { ...result, ...(error ? { error } : {}) }, redo);
    return { said, done: result.done.length > 0 };
  };

  const define = (
    id: string,
    title: Key,
    keywords: string[],
    answer: (args: unknown) => Promise<{ said: string; done?: boolean }>,
  ) =>
    commands?.define(id, {
      title: () => erisText(lang(), title),
      owner: "desk",
      keywords,
      run: async (args?: unknown) => {
        const answered = await answer(args);
        say(answered.said, args);
        return answered;
      },
    }) ?? (() => {});

  const offs = [
    define(UNDO_HERS, "undo.title", ["undo", "take back", "되돌려", "되돌리기"], (args) =>
      undo(false, args),
    ),
    define(REDO_HERS, "undo.redoTitle", ["redo", "다시 해"], (args) => undo(true, args)),
    define(HER_ACTS, "undo.actsTitle", ["what did you do", "방금 뭐 했어"], async () => {
      const { run, listed } = await runOnTop();
      return { said: actsLine(lang(), listed ?? (await core.call("brain.acts", {})), run) };
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}

/**
 * Her spoken answer with "되돌려", "다시 해" and "방금 뭐 했어?" answered first: the command runs
 * quietly and its line is her answer, which her voice turn says. Any other line goes to `answer`.
 */
export function undoFirst(
  ctx: Pick<ShellCtx, "runtime">,
  answer: TalkDeps["answer"],
): TalkDeps["answer"] {
  return async (text, soFar, voice, ...clock) => {
    const undo = undoIntent(text);
    const commands = ctx.runtime.commands;
    if (!undo || !commands?.has(undo)) return answer(text, soFar, voice, ...clock);
    const done = (await commands.run(undo, { quiet: true })) as { said?: string } | undefined;
    return { text: done?.said ?? "" };
  };
}
