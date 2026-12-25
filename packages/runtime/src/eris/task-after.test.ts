import { describe, expect, it } from "vitest";
import { emptyState, Store } from "../shell/state";
import { answerNow, turnOf, waitFor } from "./task-after";
import type { ErisTask } from "./tasks";

const task = (key: number, more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n: key,
  line: `line ${key}`,
  spoken: false,
  state: "running",
  startedAt: key,
  calls: 0,
  turnId: `t${key}`,
  ...more,
});

function desk(tasks: ErisTask[]) {
  const store = new Store(emptyState("en"));
  store.set({ erisTasks: tasks });
  let fire: (() => void) | undefined;
  const later = (run: () => void) => {
    fire = run;
    return () => {
      fire = undefined;
    };
  };
  return { store, later, timeUp: () => fire?.() };
}

describe("she waits for a running request herself (ADR 0779)", () => {
  it("answers at once for a request that ended, or none of that turn", () => {
    const tasks = [task(1, { state: "done", reply: "3 messages sorted" })];
    expect(answerNow(tasks, "t1")).toEqual({ ended: "done", answer: "3 messages sorted" });
    expect(answerNow(tasks, "t9")).toMatchObject({ ended: false });
    expect(answerNow([task(2)], "t2")).toBeUndefined();
    expect(turnOf({ turn: " t3 " })).toBe("t3");
    expect(turnOf({})).toBe("");
  });

  it("waits until the request ends, and says how", async () => {
    const d = desk([task(1)]);
    const waited = waitFor(d.store, "t1", 1000, d.later);
    d.store.set((s) => ({
      erisTasks: s.erisTasks.map((t) => ({ ...t, state: "failed" as const, reply: "No mail" })),
    }));
    expect(await waited).toEqual({ ended: "failed", answer: "No mail" });
  });

  it("says the request still runs once it waited long enough", async () => {
    const d = desk([task(1)]);
    const waited = waitFor(d.store, "t1", 1000, d.later);
    d.timeUp();
    expect(await waited).toMatchObject({
      ended: false,
      say: expect.stringContaining("still runs"),
    });
  });
});
