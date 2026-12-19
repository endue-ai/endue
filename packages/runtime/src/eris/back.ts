/**
 * Back at the desk (ADR 0812). The desk keeps when it was last seen running and which version it
 * was (`eris.back` in its storage, written at start and every minute). A start after that shows
 * one card of hers, a little after the first run's greeting: the windows put back as they were
 * left, the runs that ended while it was away, her turn and her delegated tasks the stop cut short,
 * today's next event (only where she already may read the calendar; she never asks for it here),
 * and the version when it is a new one. What was cut short she offers to pick up: "이어서" or
 * "continue", typed or said, or `desk.eris.continue`, runs her cut turn again as a line of hers
 * with what it had already done, and runs her stopped tasks again. Nothing runs again by itself
 * (ADR 0507). While the screen is shared her card is not shown, and the cut turn is told on a
 * notice as before.
 */
import type { BridgeClient, EventItem, Language, RunItem, UpdateStatus } from "@endue-ai/bridge";
import type { CutTurn } from "../bridge/types";
import { CARD } from "../eris-card/commands";
import { readsOf } from "../feed/reads";
import type { ShellCtx } from "../shell/context";
import { againLine, type BackFacts, backWords, CONTINUE_WORDS, MOST } from "./back-words";
import { erisText } from "./copy";
import { CUT_TOLD, tellCutTurn } from "./cut-turn";
import { RUN_AGAIN } from "./delegation-store";
import { herVoice } from "./her-voice";
import { runLine } from "./lines";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";
import { OFFER_MS, offersFor } from "./offer";

/** When the desk was last seen running, and its version then. */
export const SEEN_KEY = "eris.back";
/** The delegated tasks already told as stopped. */
export const TOLD_KEY = "eris.back.told";
export const CONTINUE = "desk.eris.continue";
/** How often the desk writes that it is still running. */
export const EVERY_MS = 60_000;
/** How long after the desk is ready her card comes: after the first run's greeting (4.2 s). */
export const AFTER_MS = 5_000;
/** How long her card stays, in seconds. */
const SECONDS = 30;
/** Tasks told as stopped kept, newest last. */
const TOLD_MOST = 50;

interface Seen {
  at: number;
  version?: string;
}

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "wall">;

export interface BackOptions {
  /** When the desk is ready for her: its apps mounted and its windows put back. */
  ready: Promise<unknown>;
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Overrides for tests. */
  after?: number;
  every?: number;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function mountBack(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  options: BackOptions,
): () => void {
  const { store, runtime } = ctx;
  const storage = ctx.bridge.storage;
  const lang = (): Language => store.get().lang;
  const aloud = voiceIf(() => mannerOf(store.get()).voice, options.speak ?? herVoice(ctx));
  let gone = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let beat: ReturnType<typeof setInterval> | undefined;
  /** What "continue" picks up, while it waits. */
  let pending: { cut?: CutTurn; tasks: string[] } | undefined;

  const version = (): Promise<string | undefined> =>
    core.call("update.status", { scope: { permission: "update:manage" } }).then(
      (status: UpdateStatus) => status.current.version,
      () => undefined,
    );

  const ended = async (since: number | undefined): Promise<BackFacts["ended"]> => {
    if (since === undefined) return [];
    const runs = await readsOf(core, lang)
      .query<RunItem>("run", {
        where: [{ field: "endedAt", op: "gt", value: iso(since) }],
        sort: [{ field: "endedAt", dir: "desc" }],
        limit: MOST * 4,
      })
      .catch((): RunItem[] => []);
    return runs
      .filter((run) => run.state === "done" || run.state === "failed")
      .map((run) => ({ title: run.title, failed: run.state === "failed" }));
  };

  /** Today's next event, only where reading the calendar was already allowed. */
  const next = async (now: number): Promise<BackFacts["next"]> => {
    const permission = { permission: "data:read" as const, kinds: ["event" as const] };
    const { grants } = await core.call("perm.query", { permission }).catch(() => ({ grants: [] }));
    if (grants.length === 0) return undefined;
    const end = new Date(now);
    end.setHours(24, 0, 0, 0);
    const [event] = await readsOf(core, lang)
      .query<EventItem>("event", {
        where: [
          { field: "start", op: "gte", value: iso(now) },
          { field: "start", op: "lt", value: iso(end.getTime()) },
        ],
        sort: [{ field: "start", dir: "asc" }],
        limit: 1,
      })
      .catch((): EventItem[] => []);
    const start = event ? Date.parse(event.start) : Number.NaN;
    return event && Number.isFinite(start) ? { title: event.title, start } : undefined;
  };

  const cutTurn = async (): Promise<CutTurn | undefined> => {
    const cut = await ctx.bridge.brain?.kept?.cutTurn().catch(() => null);
    if (!cut) return undefined;
    const told = await storage.get<string>(CUT_TOLD).catch(() => undefined);
    return told === cut.turnId ? undefined : cut;
  };

  const stopped = async () => {
    const told = new Set((await storage.get<string[]>(TOLD_KEY).catch(() => undefined)) ?? []);
    return store
      .get()
      .helpers.filter((row) => row.batch && row.state === "interrupted" && !told.has(row.id));
  };

  const windows = () =>
    Object.values(store.get().wm.windows).reduce((sum, list) => sum + list.length, 0);

  const pickUp = async (): Promise<boolean> => {
    const waiting = pending;
    pending = undefined;
    offersFor(store).drop("back");
    if (!waiting) return false;
    for (const id of waiting.tasks) await runtime.commands?.run(RUN_AGAIN, { id }).catch(() => {});
    if (waiting.cut) void runLine(store, againLine(lang(), waiting.cut)).catch(() => {});
    return true;
  };

  const tell = async (seen: Seen | undefined, now: string | undefined) => {
    const at = ctx.wall();
    const [cut, rows, done, coming] = await Promise.all([
      cutTurn(),
      stopped(),
      ended(seen?.at),
      next(at),
    ]);
    if (gone) return;
    const updated = seen?.version && now && seen.version !== now ? now : undefined;
    const facts: BackFacts = {
      windows: windows(),
      ended: done,
      ...(cut ? { cut } : {}),
      stopped: rows.map((row) => row.task),
      ...(coming ? { next: coming } : {}),
      ...(updated ? { updated } : {}),
    };
    const words = backWords(lang(), facts, at);
    if (!words) return;
    const shown = (await Promise.resolve(
      runtime.commands?.run(CARD, {
        title: words.title,
        text: words.lines.join("\n\n"),
        seconds: SECONDS,
      }),
    ).catch(() => undefined)) as { shown?: boolean } | undefined;
    // Not shown (the screen is shared, or no card here): the cut turn keeps its notice.
    if (cut && shown?.shown !== true) await tellCutTurn(ctx);
    else if (cut) await storage.set(CUT_TOLD, cut.turnId).catch(() => {});
    if (rows.length) {
      const told = (await storage.get<string[]>(TOLD_KEY).catch(() => undefined)) ?? [];
      const ids = [...told, ...rows.map((row) => row.id)].slice(-TOLD_MOST);
      await storage.set(TOLD_KEY, ids).catch(() => {});
    }
    if (gone) return;
    if (words.say) {
      ctx.eris.say(words.say);
      aloud(words.say, lang());
    }
    if (!words.resumable) return;
    pending = { ...(cut ? { cut } : {}), tasks: rows.map((row) => row.id) };
    offersFor(store).ask({
      id: "back",
      until: ctx.wall() + OFFER_MS,
      words: CONTINUE_WORDS[lang()],
      yes: pickUp,
      no: () => {
        pending = undefined;
      },
    });
  };

  void (async () => {
    const seen = await storage.get<Seen>(SEEN_KEY).catch(() => undefined);
    const now = await version();
    const keep = () =>
      void storage
        .set(SEEN_KEY, { at: ctx.wall(), ...(now ? { version: now } : {}) })
        .catch(() => {});
    keep();
    beat = setInterval(keep, options.every ?? EVERY_MS);
    await options.ready;
    if (gone) return;
    timer = setTimeout(() => void tell(seen, now).catch(() => {}), options.after ?? AFTER_MS);
  })();

  const offContinue =
    runtime.commands?.define(CONTINUE, {
      title: () => erisText(lang(), "back.continue"),
      owner: "desk",
      keywords: ["eris", "continue", "resume", "restart", "이어서", "재시작"],
      run: async () => {
        if (!(await pickUp())) return { picked: false, why: erisText(lang(), "back.nothing") };
        return { picked: true };
      },
    }) ?? (() => {});

  return () => {
    gone = true;
    clearTimeout(timer);
    clearInterval(beat);
    offersFor(store).drop("back");
    offContinue();
  };
}
