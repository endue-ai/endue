/**
 * Her lines of work (ADR 0779): a task, and the tasks that follow it, one after another, each in
 * the session the one before ran in. A line is named by its first task's key; a task that follows
 * keeps it in `follows` and the first task's number, so "1번" names the whole line while any of it
 * runs. Lines run side by side; inside one, a task waits until every task before it ended. Pure.
 */
import type { FollowTarget } from "./task-follow";
import { type ErisTask, isOpen } from "./tasks";

/** The key of the line `t` is in: its first task's. */
export const lineOf = (t: ErisTask): number => t.follows ?? t.key;

/** The tasks of line `line`, first to last. */
export function tasksOf(tasks: readonly ErisTask[], line: number): ErisTask[] {
  return tasks.filter((t) => lineOf(t) === line).sort((a, b) => a.key - b.key);
}

/** Every line in `tasks`, each first to last, in the order their first tasks came. */
export function linesIn(tasks: readonly ErisTask[]): ErisTask[][] {
  const lines = new Map<number, ErisTask[]>();
  for (const t of [...tasks].sort((a, b) => a.key - b.key)) {
    const line = lineOf(t);
    lines.set(line, [...(lines.get(line) ?? []), t]);
  }
  return [...lines.values()];
}

/** Whether `t` waits its turn: a task before it in its line is still open. */
export function queued(t: ErisTask, tasks: readonly ErisTask[]): boolean {
  return tasksOf(tasks, lineOf(t)).some((o) => o.key < t.key && isOpen(o));
}

/** The open task of `t`'s line that runs now: the first one still open. */
export function runningOf(tasks: readonly ErisTask[], line: number): ErisTask | undefined {
  return tasksOf(tasks, line).find(isOpen);
}

/** Where a line that follows goes: the line, its number, and the turn it waits for. */
export interface Joined {
  line: number;
  n: number;
  after: string;
}

/** The open line `target` names, and the last turn in it; undefined while none is open. */
export function joinOf(tasks: readonly ErisTask[], target: FollowTarget): Joined | undefined {
  const open = tasks.filter(isOpen);
  const named =
    "n" in target
      ? open.find((t) => t.n === target.n)
      : open.reduce<ErisTask | undefined>((a, t) => (!a || t.key > a.key ? t : a), undefined);
  if (!named) return undefined;
  return joinLine(tasks, lineOf(named));
}

/** Line `line`, when it is open and its last task has a turn to wait for. */
export function joinLine(tasks: readonly ErisTask[], line: number): Joined | undefined {
  const last = tasksOf(tasks, line).filter(isOpen).at(-1);
  if (!last?.turnId) return undefined;
  return { line, n: last.n, after: last.turnId };
}
