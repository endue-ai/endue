import { describe, expect, it } from "vitest";
import type { BrainStep } from "../bridge/types";
import { emptyState, Store } from "../shell/state";
import { added, type ErisTask, freeNumber, isOpen, KEPT_ENDED, trackTask } from "./tasks";

const task = (key: number, n: number, state: ErisTask["state"] = "running"): ErisTask => ({
  key,
  n,
  line: `line ${key}`,
  spoken: false,
  state,
  startedAt: key,
  calls: 0,
});

const tool = (command: string, title?: string): BrainStep => ({
  kind: "tool",
  callId: `c-${command}`,
  command,
  provider: "example.mail",
  ...(title ? { title } : {}),
});

describe("her tasks (ADR 0728)", () => {
  it("numbers a new task with the smallest number no open task has", () => {
    expect(freeNumber([])).toBe(1);
    expect(freeNumber([task(1, 1), task(2, 2)])).toBe(3);
    expect(freeNumber([task(1, 1, "done"), task(2, 2)])).toBe(1);
    expect(freeNumber([task(1, 1), task(3, 3)])).toBe(2);
  });

  it("keeps the last few ended tasks and every open one", () => {
    let list: ErisTask[] = [];
    for (let k = 1; k <= KEPT_ENDED + 3; k++) list = added(list, task(k, k, "done"));
    list = added(list, task(99, 1));
    expect(list.filter(isOpen).map((t) => t.key)).toEqual([99]);
    expect(list.filter((t) => !isOpen(t))).toHaveLength(KEPT_ENDED);
    expect(list.at(0)?.key).toBe(4);
  });

  it("follows a turn from its line to its end", () => {
    const store = new Store(emptyState("en"));
    let clock = 1000;
    const one = trackTask(store, "  Tidy my inbox ", true, () => clock);
    const two = trackTask(store, "Write the blog draft", false, () => clock);
    expect(store.get().erisTasks.map((t) => [t.n, t.line, t.state])).toEqual([
      [1, "Tidy my inbox", "running"],
      [2, "Write the blog draft", "running"],
    ]);
    one.named("t7");
    one.step(tool("example.mail.latest", "Latest mail"));
    one.step({ ...tool("example.mail.latest"), kind: "tool-result", ok: true });
    two.waiting(true);
    clock = 5000;
    one.end({ text: "Done.\nThree moved." });
    const [a, b] = store.get().erisTasks;
    expect(a).toMatchObject({
      turnId: "t7",
      calls: 1,
      state: "done",
      endedAt: 5000,
      answer: "Done.",
    });
    expect(a?.now).toContain("Latest mail");
    expect(b?.state).toBe("waiting");
    two.waiting(false);
    two.end({ text: "", reason: "stopped" });
    expect(store.get().erisTasks.at(1)?.state).toBe("stopped");
    // A third takes number 1 again, now that both ended.
    trackTask(store, "Open the calendar", false, () => clock);
    expect(store.get().erisTasks.at(-1)?.n).toBe(1);
  });
});
