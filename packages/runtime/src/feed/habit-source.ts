/**
 * Where habits come from (ADR 0628): the core's command log (`cmd.recent`), read every five minutes
 * and kept on this computer under `eris-habits`, command ids and times only, 28 days. Only the
 * person's runs count (the desk's and apps'; never Eris's, agents' or routines'), of commands a
 * routine can run as they are: offered to agents, not read-only, not irreversible, without required
 * arguments, and not failed. Right after a sitting that makes a habit, she offers it once through
 * the feed; a no is kept. A yes runs `desk.habits.make`, which makes the routine.
 */
import type { BridgeClient, CommandInfo, CommandInvocation, Language } from "@endue-ai/bridge";
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import { feedText } from "./copy";
import type { ItemHooks } from "./entry";
import { findHabits, type Habit, type Run } from "./habit";
import { coveredBy, listOf, routineOf, whenText } from "./habit-routine";
import type { FeedItem } from "./types";

export const HABITS_KEY = "eris-habits";
export const MAKE_HABIT = "desk.habits.make";
const MINUTE = 60_000;
const LOOK_MS = 5 * MINUTE;
const KEEP_MS = 28 * 1440 * MINUTE;
const MAX_LOG = 3000;
/** She offers a habit only this soon after the sitting that made it. */
const FRESH_MS = 60 * MINUTE;
/** An offer not said by then is dropped. */
const LAPSE_MS = 120 * MINUTE;

interface Kept {
  log: Run[];
  /** The latest invocation read, and the ids read at that time. */
  seen: { at: number; ids: string[] };
  offered: string[];
  declined: string[];
  made: string[];
}

export interface HabitDeps {
  on(): boolean;
  take(item: FeedItem, hooks?: ItemHooks): void;
  every(ms: number, look: () => void): () => void;
}

export interface HabitWatch {
  stop(): void;
  /** She told the habit with `key`: it is not offered again. */
  told(key: string): void;
  /** The person said no to it: kept, and never offered again. */
  no(key: string): void;
}

type Ctx = Pick<ShellCtx, "store" | "wall" | "bridge" | "runtime">;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function keptOf(value: unknown): Kept {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const seen = (v.seen && typeof v.seen === "object" ? v.seen : {}) as Record<string, unknown>;
  const log = Array.isArray(v.log)
    ? v.log.filter(
        (r): r is Run =>
          !!r && typeof r === "object" && typeof r.id === "string" && typeof r.at === "number",
      )
    : [];
  return {
    log: log.map(({ id, at }) => ({ id, at })),
    seen: { at: typeof seen.at === "number" ? seen.at : 0, ids: strings(seen.ids) },
    offered: strings(v.offered),
    declined: strings(v.declined),
    made: strings(v.made),
  };
}

/** The person's own runs: the desk's and apps' (their ids hold no colon), never a brain's. */
const persons = (caller: string) =>
  caller === "desk" || (caller !== "eris" && !caller.includes(":"));

/** A command a routine can run as it is. */
function runnable(info: CommandInfo | undefined): boolean {
  if (info?.agent !== true || info.readOnly || info.irreversible) return false;
  const required = (info.argsSchema as { required?: unknown } | undefined)?.required;
  return !Array.isArray(required) || required.length === 0;
}

export function watchHabits(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  deps: HabitDeps,
): HabitWatch {
  const lang = (): Language => ctx.store.get().lang;
  let kept: Kept | undefined;
  let mounted = true;
  let looking = false;
  /** The habits offered while the desk runs, with their steps' titles, for a yes. */
  const offered = new Map<string, { habit: Habit; titles: string[] }>();

  const save = () => {
    if (kept) void ctx.bridge.storage.set(HABITS_KEY, kept).catch(() => {});
  };
  const mark = (list: "offered" | "declined" | "made", key: string) => {
    if (kept && !kept[list].includes(key)) kept[list].push(key);
    save();
  };

  /** Read what the core ran since the last look into the log. */
  const read = async (now: number): Promise<Map<string, CommandInfo>> => {
    const k = kept as Kept;
    const [recent, listed] = await Promise.all([
      core.call("cmd.recent", { scope: { permission: "perm:manage" } }),
      core.call("cmd.list", { scope: { permission: "cmd:invoke", ids: ["*"] } }),
    ]);
    const infos = new Map((listed?.commands ?? []).map((c) => [c.id, c]));
    const fresh = (recent?.invocations ?? [])
      .map((i: CommandInvocation) => ({ i, at: Date.parse(i.at) }))
      .filter(
        ({ i, at }) => at > k.seen.at || (at === k.seen.at && !k.seen.ids.includes(i.invocationId)),
      );
    for (const { i, at } of fresh) {
      if (at > k.seen.at) k.seen = { at, ids: [] };
      if (at === k.seen.at) k.seen.ids.push(i.invocationId);
      if (i.ok !== false && persons(i.caller) && runnable(infos.get(i.id)))
        k.log.push({ id: i.id, at });
    }
    k.log = k.log.filter((r) => now - r.at <= KEEP_MS).slice(-MAX_LOG);
    return infos;
  };

  const look = async () => {
    if (!kept || !mounted || looking || !deps.on()) return;
    looking = true;
    try {
      const now = ctx.wall();
      const infos = await read(now);
      const k = kept;
      const done = new Set([...k.offered, ...k.declined, ...k.made]);
      const due = findHabits(k.log, now).filter(
        (h) => !done.has(h.key) && now - h.last <= FRESH_MS,
      );
      if (due.length > 0) {
        const listed = await core.call("routines.list", {}).catch(() => undefined);
        const routines = (listed?.routines ?? []).map((l) => l.routine);
        const habit = due.find((h) => !routines.some((r) => coveredBy(r, h)));
        if (habit) offer(habit, infos, now);
      }
      save();
    } catch {
      // The log is read again at the next look.
    } finally {
      looking = false;
    }
  };

  const offer = (habit: Habit, infos: Map<string, CommandInfo>, now: number) => {
    const titles = habit.steps.map((id) => infos.get(id)?.title ?? id);
    offered.set(habit.key, { habit, titles });
    const steps = listOf(lang(), titles);
    deps.take(
      {
        key: habit.key,
        source: "habits",
        kind: "habit",
        importance: "high",
        line: feedText(lang(), "habits.line", { when: whenText(lang(), habit), steps }),
        step: {
          ask: feedText(lang(), "habits.ask"),
          command: MAKE_HABIT,
          args: { key: habit.key },
        },
        at: now,
        until: now + LAPSE_MS,
      },
      { told: () => watch.told(habit.key), no: () => watch.no(habit.key) },
    );
  };

  const stopMake = ctx.runtime.commands.define(MAKE_HABIT, {
    title: () => feedText(lang(), "command.habitsMake"),
    owner: "desk",
    run: async (args) => {
      const key = (args as { key?: unknown } | undefined)?.key;
      const found = typeof key === "string" ? offered.get(key) : undefined;
      if (!found || kept?.made.includes(found.habit.key))
        throw new CommandError("failed", "No habit she offered has that key");
      const routine = routineOf(lang(), found.habit, found.titles);
      const set = await core.call("routines.set", { routine });
      mark("made", found.habit.key);
      return set;
    },
  });

  const stopLook = deps.every(LOOK_MS, () => void look());
  void ctx.bridge.storage
    .get<unknown>(HABITS_KEY)
    .catch(() => undefined)
    .then((value) => {
      if (mounted) kept = keptOf(value);
    });

  const watch: HabitWatch = {
    stop: () => {
      mounted = false;
      stopLook();
      stopMake();
    },
    told: (key) => mark("offered", key),
    no: (key) => {
      mark("declined", key);
      mark("offered", key);
    },
  };
  return watch;
}
