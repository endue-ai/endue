import { describe, expect, it, vi } from "vitest";
import { emptyState, Store } from "../shell/state";
import { controlTask, named, standing, stopTask } from "./task-control";
import type { ErisTask } from "./tasks";

const task = (key: number, n: number, line: string, more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n,
  line,
  spoken: false,
  state: "running",
  startedAt: key,
  calls: 0,
  turnId: `t${key}`,
  ...more,
});

function desk(tasks: ErisTask[]) {
  const store = new Store(emptyState("ko"));
  store.set({ erisTasks: tasks });
  const stop = vi.fn(async (_turn: string) => true);
  const ctx = { store, bridge: { brain: { stop } } } as never;
  return { ctx, stop, store };
}

const TASKS = [
  task(1, 1, "메일 정리해줘", { now: "메일 · 받은편지함" }),
  task(2, 2, "블로그 초안 써줘", { state: "waiting" }),
  task(3, 3, "다운로드 폴더 정리해줘", { state: "done" }),
];

describe("the person's word on one of her tasks (ADR 0728)", () => {
  it("finds open tasks by number, by the newest, or by words", () => {
    expect(named(TASKS, { n: 2 }).map((t) => t.key)).toEqual([2]);
    expect(named(TASKS, { n: 3 })).toEqual([]);
    expect(named(TASKS, { last: true }).map((t) => t.key)).toEqual([2]);
    expect(named(TASKS, { words: ["정리"] }).map((t) => t.key)).toEqual([1]);
  });

  it("stops the task a line names, and only it", async () => {
    const d = desk(TASKS);
    expect(await controlTask(d.ctx, "메일 거 멈춰")).toBe("1번 작업을 멈췄어요: 메일 정리해줘");
    expect(d.stop).toHaveBeenCalledWith("t1");
    expect(d.stop).toHaveBeenCalledTimes(1);
  });

  it("says how a task stands without stopping it", async () => {
    const d = desk(TASKS);
    expect(await controlTask(d.ctx, "1번 어디까지 했어?")).toBe(
      "1번 작업을 하고 있어요: 메일 · 받은편지함",
    );
    expect(await controlTask(d.ctx, "2번 어디까지 했어?")).toContain("답을 기다리고");
    expect(d.stop).not.toHaveBeenCalled();
    expect(standing("en", task(9, 4, "Open mail"))).toBe("Task 4 has just started: Open mail");
  });

  it("asks back when a line names several, and leaves a line that names none to her", async () => {
    const d = desk([task(1, 1, "메일 정리해줘"), task(2, 2, "메일 답장 써줘")]);
    expect(await controlTask(d.ctx, "메일 거 멈춰")).toBe(
      "어느 작업이요? 1번 메일 정리해줘, 2번 메일 답장 써줘",
    );
    expect(controlTask(d.ctx, "캘린더 거 멈춰")).toBeNull();
    expect(controlTask(d.ctx, "메일 정리해줘")).toBeNull();
    expect(d.stop).not.toHaveBeenCalled();
  });

  it("does not stop a task with no turn yet, or one that ended", async () => {
    const d = desk([
      task(1, 1, "메일", { turnId: undefined }),
      task(2, 2, "폴더", { state: "done" }),
    ]);
    expect(await stopTask(d.ctx, 1)).toBe(false);
    expect(await stopTask(d.ctx, 2)).toBe(false);
    expect(d.stop).not.toHaveBeenCalled();
  });

  it("names a line of work by its number, stops it all, and tells how its running task stands", async () => {
    // Line 1: the mail runs, the summary follows it and waits its turn.
    const d = desk([
      task(1, 1, "메일 정리해줘", { now: "메일 · 받은편지함" }),
      task(2, 2, "블로그 초안 써줘"),
      task(3, 1, "끝나면 요약해서 보내줘", { follows: 1 }),
    ]);
    expect(named(d.store.get().erisTasks, { n: 1 }).map((t) => t.key)).toEqual([1]);
    expect(await controlTask(d.ctx, "1번 어디까지 했어?")).toBe(
      "1번 작업을 하고 있어요: 메일 · 받은편지함",
    );
    expect(await controlTask(d.ctx, "1번 멈춰")).toBe("1번 작업을 멈췄어요: 메일 정리해줘");
    expect(d.stop.mock.calls.map(([turn]) => turn)).toEqual(["t1", "t3"]);
  });

  it("stops a task that follows, and those after it, not the one before it", async () => {
    const d = desk([
      task(1, 1, "메일 정리해줘"),
      task(2, 1, "끝나면 요약해줘", { follows: 1 }),
      task(3, 1, "그다음 보내줘", { follows: 1 }),
    ]);
    expect(await stopTask(d.ctx, 2)).toBe(true);
    expect(d.stop.mock.calls.map(([turn]) => turn)).toEqual(["t2", "t3"]);
  });

  it("stops a split request whole by its number, and a part alone by its name (ADR 0781)", async () => {
    const tasks = [
      task(1, 1, "세 폴더 정리해줘", { state: "done", parts: 2 }),
      task(2, 1, "문서 폴더", { part: { of: 1, i: 1 } }),
      task(3, 1, "사진 폴더", { part: { of: 1, i: 2 } }),
      task(4, 1, "갈래 합쳐서 답하기", { follows: 1, sums: true }),
    ];
    const one = desk(tasks);
    expect(named(tasks, { n: 1, part: 2 }).map((t) => t.key)).toEqual([3]);
    expect(await controlTask(one.ctx, "1-2 멈춰")).toBe("1-2번 작업을 멈췄어요: 사진 폴더");
    expect(one.stop.mock.calls.map(([turn]) => turn)).toEqual(["t3"]);
    const all = desk(tasks);
    expect(await controlTask(all.ctx, "1번 멈춰")).toBe("1번 작업을 멈췄어요: 세 폴더 정리해줘");
    expect(all.stop.mock.calls.map(([turn]) => turn)).toEqual(["t2", "t3", "t4"]);
    // The first task's Stop, once it split and ended, stops what is still open after it.
    const head = desk(tasks);
    expect(await stopTask(head.ctx, 1)).toBe(true);
    expect(head.stop.mock.calls.map(([turn]) => turn)).toEqual(["t2", "t3", "t4"]);
  });
});
