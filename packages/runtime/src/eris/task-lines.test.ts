import { describe, expect, it } from "vitest";
import {
  joinOf,
  lineOf,
  linesIn,
  partLabel,
  partsOf,
  queued,
  runningOf,
  tasksOf,
} from "./task-lines";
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

  it("runs the parts of a split request at once, what comes after them waiting for all (ADR 0781)", () => {
    const split = [
      task(1, 1, { state: "done", parts: 2 }),
      task(2, 1, { part: { of: 1, i: 1 } }),
      task(3, 1, { part: { of: 1, i: 2 }, state: "done" }),
      task(4, 1, { follows: 1, sums: true, turnId: undefined }),
    ];
    expect(split.map(lineOf)).toEqual([1, 1, 1, 1]);
    expect(split.map((t) => queued(t, split))).toEqual([false, false, false, true]);
    expect(partsOf(split, 1).map(partLabel)).toEqual(["1-1", "1-2"]);
    const over = split.map((t) => (t.key === 2 ? { ...t, state: "done" as const } : t));
    expect(queued(split[3] as ErisTask, over)).toBe(false);
    // The sum has no turn yet: a line cannot follow it.
    expect(joinOf(split, { n: 1 })).toBeUndefined();
  });
});
