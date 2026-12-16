/**
 * Her lines of work (ADR 0779): a task, and the tasks that follow it, one after another, each in
 * the session the one before ran in. A line is named by its first task's key; a task that follows
 * keeps it in `follows` and the first task's number, so "1번" names the whole line while any of it
 * runs. Lines run side by side; inside one, a task waits until every task before it ended. A
 * request she split (ADR 0781) has its parts in its line too, as "2-1", "2-2": they run at once,
 * side by side, and what comes after them in the line waits for them all. Pure.
 */
import type { FollowTarget } from "./task-follow";
import { type ErisTask, isOpen, lineOf } from "./tasks";

export { lineOf };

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

/** Whether `t` waits its turn: a task before it in its line is still open. A part never waits. */
export function queued(t: ErisTask, tasks: readonly ErisTask[]): boolean {
  if (t.part) return false;
  return tasksOf(tasks, lineOf(t)).some((o) => o.key < t.key && isOpen(o));
}

/** A part's name, its line's number and its own: "2-1". */
export const partLabel = (t: Pick<ErisTask, "n" | "part">): string =>
  t.part ? `${t.n}-${t.part.i}` : String(t.n);

/** The parts of line `line`, first to last. */
export const partsOf = (tasks: readonly ErisTask[], line: number): ErisTask[] =>
  tasksOf(tasks, line).filter((t) => t.part);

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
