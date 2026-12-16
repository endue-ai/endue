import { describe, expect, it } from "vitest";
import { joinOf, lineOf, linesIn, queued, runningOf, tasksOf } from "./task-lines";
import type { ErisTask } from "./tasks";

const task = (key: number, n: number, more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n,
  line: `line ${key}`,
  spoken: false,
  state: "running",
  startedAt: key,
  calls: 0,
  turnId: `t${key}`,
  ...more,
});

// Line 1: task 1 runs, task 3 follows it. Line 2: task 2 alone. Task 4 ended long ago.
const TASKS = [task(1, 1), task(2, 2), task(3, 1, { follows: 1 }), task(4, 0, { state: "done" })];

describe("her lines of work (ADR 0779)", () => {
  it("keeps each task in the line of the one it follows, first to last", () => {
    expect(TASKS.map(lineOf)).toEqual([1, 2, 1, 4]);
    expect(tasksOf(TASKS, 1).map((t) => t.key)).toEqual([1, 3]);
    expect(linesIn(TASKS).map((l) => l.map((t) => t.key))).toEqual([[1, 3], [2], [4]]);
  });

  it("has a task wait its turn while one before it in its line is open", () => {
    const [first, , next] = TASKS as [ErisTask, ErisTask, ErisTask];
    expect(queued(first, TASKS)).toBe(false);
    expect(queued(next, TASKS)).toBe(true);
    const ended = TASKS.map((t) => (t.key === 1 ? { ...t, state: "done" as const } : t));
    expect(queued(next, ended)).toBe(false);
    expect(runningOf(ended, 1)?.key).toBe(3);
  });

  it("joins a line after its last open task, by number or as the newest", () => {
    expect(joinOf(TASKS, { n: 1 })).toEqual({ line: 1, n: 1, after: "t3" });
    expect(joinOf(TASKS, { n: 2 })).toEqual({ line: 2, n: 2, after: "t2" });
    // The newest open task is task 3, of line 1.
    expect(joinOf(TASKS, { last: true })).toEqual({ line: 1, n: 1, after: "t3" });
    expect(joinOf(TASKS, { n: 5 })).toBeUndefined();
    // A task the core has not named yet has no turn to wait for.
    expect(joinOf([task(1, 1, { turnId: undefined })], { n: 1 })).toBeUndefined();
  });
});
