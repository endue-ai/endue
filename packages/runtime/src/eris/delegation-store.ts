/** Eris's delegated tasks across restarts (ADR 0507): the core keeps every row the scheduler
 * changes, a start fills the list from it (a task a stopped desk left queued or running comes back
 * `interrupted`, and nothing starts by itself; one whose run outlived the desk is joined, ADR 0580),
 * Run again schedules the same task for the same agent with the replies its prerequisites gave,
 * older rows load a page at a time, and Clear empties the finished history. Hosts without a core
 * keep the list in memory, as before. */
import type { KeptTask, KeptWork } from "../bridge/types";
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { Helper } from "./delegation";

export const RUN_AGAIN = "desk.eris.run-again";
export const CLEAR = "desk.eris.clear-helpers";
const ERIS = "agent:eris";
const AGAIN = new Set(["interrupted", "failed", "stopped"]);

/** A prerequisite's row and how it ended, for a task run again. */
export interface Given {
  row: Helper;
  end: Pick<Helper, "state" | "text">;
}

const toKept = (row: Helper): KeptTask => {
  const { id, batch, source, agent, name, task, state, text } = row;
  return {
    id,
    batch,
    source,
    agent,
    name,
    task,
    state,
    text,
    ...(row.changeFiles ? { changeFiles: true } : {}),
    ...(row.folder ? { folder: row.folder } : {}),
    ...(row.after?.length ? { after: row.after } : {}),
    ...(row.conversationUrl ? { conversationUrl: row.conversationUrl } : {}),
    ...(row.session ? { session: row.session } : {}),
    ...(row.fork ? { fork: true } : {}),
    ...(row.sessionId ? { sessionId: row.sessionId } : {}),
    ...(row.baton ? { baton: row.baton.slice(0, 8000) } : {}),
    ...(row.added?.length ? { added: row.added } : {}),
    ...(row.why ? { why: row.why } : {}),
    ...(row.sessionTitle ? { sessionTitle: row.sessionTitle.slice(0, 200) } : {}),
    ...(row.sessionAt ? { sessionAt: row.sessionAt } : {}),
    ...(row.follows ? { follows: row.follows } : {}),
  };
};

const fromKept = (task: KeptTask): Helper => ({
  id: task.id,
  batch: task.batch,
  source: task.source,
  agent: task.agent,
  name: task.name,
  task: task.task,
  state: task.state,
  text: task.text,
  ...(task.changeFiles ? { changeFiles: true } : {}),
  ...(task.folder ? { folder: task.folder } : {}),
  ...(task.after?.length ? { after: task.after } : {}),
  ...(task.conversationUrl ? { conversationUrl: task.conversationUrl } : {}),
  ...(task.session ? { session: task.session } : {}),
  ...(task.fork ? { fork: true } : {}),
  ...(task.sessionId ? { sessionId: task.sessionId } : {}),
  ...(task.baton ? { baton: task.baton } : {}),
  ...(task.added?.length ? { added: task.added } : {}),
  ...(task.why ? { why: task.why } : {}),
  ...(task.sessionTitle ? { sessionTitle: task.sessionTitle } : {}),
  ...(task.sessionAt ? { sessionAt: task.sessionAt } : {}),
  ...(task.follows ? { follows: task.follows } : {}),
});

/** The highest batch number among `rows` (batch-7 → 7), so new batches never reuse an id. */
export const lastBatch = (rows: readonly Helper[]) =>
  rows.reduce((top, row) => Math.max(top, Number(/^batch-(\d+)$/.exec(row.batch)?.[1] ?? 0)), 0);

export interface Keeper {
  /** Resolves once the kept rows are in the list. */
  ready: Promise<void>;
  /** Whether they are already. */
  loaded(): boolean;
  save(rows: readonly Helper[]): void;
  /** Read the next page into the list; false when there is none. */
  more(): Promise<boolean>;
  off(): void;
}

/**
 * Keep the list in `kept` and define Run again and Clear. `again` schedules a row with its
 * prerequisites' ends; `busy` says whether a row still waits for or has a worker; `join` takes the
 * kept rows before anything may run again (ADR 0580), and the list is ready once it has.
 */
export function keepHelpers(
  ctx: ShellCtx,
  again: (row: Helper, given: Given[]) => void,
  busy: (row: Helper) => boolean,
  join: (rows: readonly Helper[]) => Promise<void> = async () => undefined,
): Keeper {
  const kept: KeptWork | undefined = ctx.bridge?.brain?.kept;
  const { commands } = ctx.runtime;
  const { store } = ctx;
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(store.get().lang, key);
  let next: number | undefined;
  let loaded = !kept;
  const save = (rows: readonly Helper[]) => {
    if (kept && rows.length) void kept.save(rows.map(toKept)).catch(() => undefined);
  };
  const add = (tasks: KeptTask[]) => {
    const known = new Set(store.get().helpers.map((row) => row.id));
    const older = tasks.map(fromKept).filter((row) => !known.has(row.id));
    store.set((s) => ({ helpers: [...s.helpers, ...older] }));
  };
  const ready = kept
    ? kept
        .list()
        .then((page) => {
          next = page.next;
          add(page.tasks);
        })
        .catch(() => undefined)
        .then(() => join(store.get().helpers))
        .catch(() => undefined)
        .finally(() => {
          loaded = true;
        })
    : Promise.resolve();
  const more = async () => {
    if (!kept || next === undefined) return false;
    const page = await kept.list(next);
    next = page.next;
    add(page.tasks);
    return true;
  };
  const fail = (text: string) => new CommandError("failed", text);
  const offAgain = commands.define(RUN_AGAIN, {
    title: () => tr("helpers.runAgain"),
    owner: "desk",
    agent: {
      description:
        "Run one of Eris's delegated tasks again, by its id, when it was interrupted by a restart, failed or was stopped. Only the person can retry file changes. Run the same task, the same agent, with the replies its prerequisites already gave.",
      args: {
        type: "object",
        properties: { id: { type: "string", minLength: 1 } },
        required: ["id"],
        additionalProperties: false,
      },
    },
    run: async (input, from) => {
      if (from.caller && from.caller !== ERIS && from.caller !== "palette")
        throw fail("Only Eris and the person may run these tasks again.");
      await ready;
      const id = (input as { id?: unknown } | undefined)?.id;
      const rows = store.get().helpers;
      const row = rows.find((r) => r.id === id);
      if (!row) throw fail(`No task ${String(id)}.`);
      if (!AGAIN.has(row.state)) return { id: row.id, state: row.state };
      const given = (row.after ?? []).flatMap((n): Given[] => {
        const dep = rows.find((r) => r.id === `${row.batch}-${n}`);
        return dep ? [{ row: dep, end: { state: dep.state, text: dep.text } }] : [];
      });
      // A restart or history clear must never turn a missing prerequisite into
      // permission to run. Replaying writes requires a fresh explicit request.
      if (
        given.length !== (row.after?.length ?? 0) ||
        given.some((dep) => dep.end.state !== "done")
      )
        throw fail(tr("helpers.blocked"));
      if (row.changeFiles && from.caller === ERIS) throw fail(tr("task.unconfirmed"));
      // Its run's session, its baton and how the session it continues was seen come again.
      const { sessionId: _ran, baton: _given, sessionTitle: _title, sessionAt: _at, ...same } = row;
      const queued: Helper = { ...same, state: "queued", text: "" };
      store.set((s) => ({ helpers: [queued, ...s.helpers.filter((r) => r.id !== row.id)] }));
      save([queued]);
      again(queued, given);
      return { id: row.id, state: "queued" };
    },
  });
  const offClear = commands.define(CLEAR, {
    title: () => tr("helpers.clear"),
    owner: "desk",
    run: async (_input, from) => {
      if (from.caller && from.caller !== "palette" && from.caller !== "desk")
        throw fail("Only the person may clear the task history.");
      const cleared = kept ? await kept.clear() : 0;
      // As the core does: a batch goes whole, once none of its tasks waits or works.
      store.set((s) => {
        const working = new Set(s.helpers.filter(busy).map((row) => row.batch));
        return { helpers: s.helpers.filter((row) => working.has(row.batch)) };
      });
      next = undefined;
      return { cleared };
    },
  });
  return {
    ready,
    loaded: () => loaded,
    save,
    more,
    off: () => {
      offAgain();
      offClear();
    },
  };
}
