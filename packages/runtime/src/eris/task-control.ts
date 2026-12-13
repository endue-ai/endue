/**
 * The person's word on one of her running tasks (ADR 0728), typed or heard: `task-intent.ts` reads
 * it, this finds the task among the open ones and stops it (`brain.stop`) or says how it stands.
 * The task panel's buttons do the same through `stopTask`. A line that names no open task is a
 * line for her as before; one that names several gets a question back with their numbers.
 */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { type TaskTarget, taskIntent } from "./task-intent";
import { type ErisTask, isOpen } from "./tasks";

type Ctx = Pick<ShellCtx, "store" | "bridge">;

/** The open tasks a target names. */
export function named(tasks: readonly ErisTask[], target: TaskTarget): ErisTask[] {
  const open = tasks.filter(isOpen);
  if ("n" in target) return open.filter((t) => t.n === target.n);
  if ("last" in target) {
    const newest = open.reduce<ErisTask | undefined>(
      (a, t) => (!a || t.startedAt >= a.startedAt ? t : a),
      undefined,
    );
    return newest ? [newest] : [];
  }
  const words = target.words.map((w) => w.toLowerCase());
  return open.filter((t) => words.some((w) => t.line.toLowerCase().includes(w)));
}

/** Stop task `key`: the core stops its turn. False when it has no turn to stop. */
export async function stopTask(ctx: Ctx, key: number): Promise<boolean> {
  const task = ctx.store.get().erisTasks.find((t) => t.key === key);
  if (!task?.turnId || !isOpen(task)) return false;
  return (await ctx.bridge.brain.stop?.(task.turnId).catch(() => false)) ?? false;
}

const short = (line: string) => (line.length > 40 ? `${line.slice(0, 39)}…` : line);

/** How a task stands, in her words. */
export function standing(lang: ReturnType<Ctx["store"]["get"]>["lang"], task: ErisTask): string {
  const vars = { n: task.n, line: short(task.line) };
  if (task.state === "waiting") return erisText(lang, "task.waiting", vars);
  if (!task.now) return erisText(lang, "task.started", vars);
  return erisText(lang, "task.working", { ...vars, now: task.now });
}

/**
 * The person's line about one of her tasks, done: her line back. Null when the line is not about
 * an open task, so it goes on to her as any line.
 */
export function controlTask(ctx: Ctx, text: string): Promise<string> | null {
  const intent = taskIntent(text);
  if (!intent) return null;
  const s = ctx.store.get();
  const found = named(s.erisTasks, intent.target);
  if (found.length === 0) return null;
  const lang = s.lang;
  if (found.length > 1) {
    const list = found
      .map((t) => erisText(lang, "task.item", { n: t.n, line: short(t.line) }))
      .join(", ");
    return Promise.resolve(erisText(lang, "task.which", { list }));
  }
  const task = found[0] as ErisTask;
  if (intent.act === "status") return Promise.resolve(standing(lang, task));
  return stopTask(ctx, task.key).then((stopped) =>
    erisText(lang, stopped ? "task.stopped" : "task.notStopped", {
      n: task.n,
      line: short(task.line),
    }),
  );
}
