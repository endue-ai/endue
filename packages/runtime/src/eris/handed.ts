/**
 * The work one of her tasks handed to other agents (`desk.eris.delegate`), as the store has it now,
 * and whether a piece of it still goes. Below both the task list (`tasks.ts`), whose numbers stay
 * taken while it goes, and the task panel (`shell/task-detail.ts`). Pure.
 */
import type { Helper } from "./delegation";
import type { ErisTask } from "./tasks";

export const busy = (h: Pick<Helper, "state">) => h.state === "queued" || h.state === "running";

/** The work `t` handed to other agents, as the store has it now: each task with what follows it
 * right after it, a follow-up or work handed over from it (ADR 0764). */
export function handedOf(t: Pick<ErisTask, "batches">, helpers: readonly Helper[]): Helper[] {
  const batches = t.batches;
  if (!batches?.length) return [];
  const out: Helper[] = [];
  const add = (row: Helper) => {
    if (out.includes(row)) return;
    out.push(row);
    // The store lists newest first; what follows a task comes in the order it was given.
    for (const next of helpers.filter((h) => h.follows?.task === row.id).reverse()) add(next);
  };
  for (const row of helpers.filter((h) => batches.includes(h.batch))) add(row);
  return out;
}

/** Whether work `t` handed to other agents still goes. */
export const handedGoes = (t: Pick<ErisTask, "batches">, helpers: readonly Helper[]): boolean =>
  handedOf(t, helpers).some(busy);
