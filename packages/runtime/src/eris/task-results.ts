/** A receipt closes a conversation turn. Its request stays open until every assigned worker ends. */
import type { BrainReply } from "../bridge/types";
import type { Store } from "../shell/state";
import type { Helper } from "./delegation-tasks";
import type { ErisTask, TaskState } from "./tasks";

export const activeWorker = (h: Helper) =>
  h.state === "queued" || h.state === "running" || h.state === "needs_input";

export function assigned(tasks: readonly ErisTask[], helpers: readonly Helper[]) {
  const batches = new Set(tasks.flatMap((t) => t.batches ?? []));
  return helpers.filter((h) => batches.has(h.batch));
}

export type Result = Pick<BrainReply, "text" | "reason">;

/** Retain a bounded extract for each worker independently of the visible list and its ordering. */
export function workerResults(
  store: Pick<Store, "get" | "watch">,
  key: number,
  receipt: Result,
  pending: (waiting: boolean) => void,
  finish: (result: Result, evidence?: string) => void,
) {
  const batches = store.get().erisTasks.find((t) => t.key === key)?.batches;
  if (!batches?.length) return finish(receipt);
  const rows = new Map<string, Helper>();
  const collect = () => {
    for (const h of store.get().helpers) if (batches.includes(h.batch)) rows.set(h.id, h);
    return [...rows.values()];
  };
  let off: (() => void) | undefined;
  const read = () => {
    const results = collect();
    const live = results.filter(activeWorker);
    if (live.length) {
      off ??= store.watch((s) => s.helpers, read);
      pending(
        live.every(
          (h) => h.state === "needs_input" || h.waiting === "baton" || h.waiting === "approval",
        ),
      );
      return;
    }
    off?.();
    const missing = batches.some((batch) => !results.some((h) => h.batch === batch));
    if (!results.length) return finish({ ...receipt, reason: receipt.reason ?? "failed" });
    const failed =
      missing || results.some((h) => h.state === "failed" || h.state === "interrupted");
    const stopped = results.some((h) => h.state === "stopped");
    const reason = receipt.reason ?? (failed ? "failed" : stopped ? "stopped" : undefined);
    const evidence = results
      .map((h) =>
        JSON.stringify({
          id: h.id,
          agent: h.name,
          state: h.state,
          result: [...h.text].slice(0, 1200).join(""),
        }),
      )
      .join("\n");
    const text = results.map((h) => `${h.name} · ${h.text.trim() || h.task}`).join("\n");
    finish({ text, reason }, evidence);
  };
  read();
}

/** A split owns its parts and sum, never a later request that follows the same line. */
export function requestOf(tasks: readonly ErisTask[], head: ErisTask) {
  if (!head.parts) return [head];
  return [head, ...tasks.filter((t) => t.splitBy === head.key)];
}

export function outcomeOf(group: readonly ErisTask[]): TaskState {
  if (group.some((t) => t.state === "running" || t.state === "waiting")) return "running";
  if (group.some((t) => t.state === "failed" || t.checked?.some((p) => p.state === "missing")))
    return "failed";
  return group.some((t) => t.state === "stopped") ? "stopped" : "done";
}

/** Share the available text between workers. Keep the assignment labels in each extract. */
export function excerpts(results: string, limit: number) {
  const rows = results.split("\n");
  const share = Math.max(0, Math.floor((limit + 1) / rows.length) - 1);
  return rows
    .map((row) => {
      const chars = [...row];
      return chars.length <= share ? row : `${chars.slice(0, Math.max(0, share - 1)).join("")}…`;
    })
    .join("\n");
}
