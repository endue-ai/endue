import { describe, expect, it, vi } from "vitest";
import type { BrainReply } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { queued } from "./task-lines";
import {
  MOST_PARTS,
  mountSplit,
  piecesOf,
  SPLIT_COMMAND,
  type SplitAnswer,
  split,
  stopHeld,
  sumText,
} from "./task-split";
import { type ErisTask, type TaskHandle, trackTask } from "./tasks";

const pieces = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ title: `folder ${i + 1}`, line: `tidy folder ${i + 1}` }));

/** A desk whose lines answer when the test says so. */
function desk() {
  const store = new Store(emptyState("ko"));
  const said: string[] = [];
  const told: string[] = [];
  const answers: Array<(reply: BrainReply) => void> = [];
  const track = (shown: string, joining?: Parameters<typeof trackTask>[4]) =>
    trackTask(store, shown, false, () => 0, joining);
  const say = (task: TaskHandle, text: string) =>
    new Promise<BrainReply>((resolve) => {
      said.push(text);
      task.named(`t${task.key}`);
      answers.push((reply) => {
        task.end(reply);
        resolve(reply);
      });
    });
  const ctx = {
    store,
    runtime: undefined,
    eris: { say: (text: string) => told.push(text), setState: () => {} },
  } as unknown as Pick<ShellCtx, "store" | "runtime" | "eris">;
  const head = track("세 폴더 정리하고 각각 요약해 줘");
  head.named("t1");
  const get = (key: number) => store.get().erisTasks.find((t) => t.key === key) as ErisTask;
  return { store, ctx, said, told, answers, track, say, head, get };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("she splits a request into parts that run at once (ADR 0781)", () => {
  it("takes two to five parts, each with a title and a line", () => {
    expect(piecesOf({ parts: pieces(1) })).toBeUndefined();
    expect(piecesOf({ parts: pieces(MOST_PARTS + 1) })).toBeUndefined();
    expect(
      piecesOf({
        parts: [
          { title: " a ", line: " do a " },
          { title: "b", line: "do b" },
        ],
      }),
    ).toEqual([
      { title: "a", line: "do a" },
      { title: "b", line: "do b" },
    ]);
    expect(piecesOf({ parts: [{ title: "a" }, { title: "b", line: "do b" }] })).toBeUndefined();
  });

  it("runs every part at once in the request's line, the sum waiting for them all", async () => {
    const d = desk();
    const labels = split(
      d.ctx,
      d,
      { handle: d.head, task: d.get(d.head.key) },
      pieces(3),
      "요약 합치기",
    );
    expect(labels).toEqual(["1-1", "1-2", "1-3"]);
    expect(d.get(d.head.key).parts).toBe(3);
    const tasks = d.store.get().erisTasks;
    const parts = tasks.filter((t) => t.part);
    expect(parts.map((t) => [t.line, t.n, t.part])).toEqual([
      ["folder 1", 1, { of: 1, i: 1 }],
      ["folder 2", 1, { of: 1, i: 2 }],
      ["folder 3", 1, { of: 1, i: 3 }],
    ]);
    // Every part was said at once; the sum was not.
    expect(d.said).toHaveLength(3);
    expect(d.said[1]).toContain("Part 1-2 of 3 of the person's request \"세 폴더 정리하고");
    expect(d.said[1]).toContain("tidy folder 2");
    const sum = tasks.find((t) => t.sums) as ErisTask;
    expect(sum).toMatchObject({ line: "요약 합치기", follows: 1, n: 1 });
    expect(parts.every((t) => !queued(t, tasks))).toBe(true);
    expect(queued(sum, tasks)).toBe(true);

    d.answers[0]?.({ text: "14 files moved" });
    d.answers[1]?.({ text: "", reason: "failed" });
    await flush();
    expect(d.said).toHaveLength(3);
    d.answers[2]?.({ text: "Album made" });
    await flush();
    // Once all ended, the sum hears each part, and its answer is hers to the request.
    expect(d.said).toHaveLength(4);
    expect(d.said[3]).toContain('1-1 "folder 1" (done): 14 files moved');
    expect(d.said[3]).toContain('1-2 "folder 2" (failed)');
    expect(d.said[3]).toContain("What summing up does: 요약 합치기.");
    d.answers[3]?.({ text: "Two folders tidied, one failed." });
    await flush();
    expect(d.told).toEqual(["Two folders tidied, one failed."]);
    expect(d.get(sum.key).state).toBe("done");
  });

  it("names the sum in the desk's language when the call gave no words", () => {
    const d = desk();
    split(d.ctx, d, { handle: d.head, task: d.get(d.head.key) }, pieces(2));
    expect(d.store.get().erisTasks.find((t) => t.sums)?.line).toBe("갈래 합쳐서 답하기");
  });

  it("sums up nothing when every part was stopped", async () => {
    const d = desk();
    split(d.ctx, d, { handle: d.head, task: d.get(d.head.key) }, pieces(2));
    for (const answer of d.answers.splice(0)) answer({ text: "", reason: "stopped" });
    await flush();
    expect(d.said).toHaveLength(2);
    expect(d.store.get().erisTasks.find((t) => t.sums)?.state).toBe("stopped");
  });

  it("stops the sum that waits for its parts, which then never runs", async () => {
    const d = desk();
    split(d.ctx, d, { handle: d.head, task: d.get(d.head.key) }, pieces(2));
    const sum = d.store.get().erisTasks.find((t) => t.sums) as ErisTask;
    expect(stopHeld(d.store, sum.key)).toBe(true);
    expect(d.get(sum.key).state).toBe("stopped");
    for (const answer of d.answers.splice(0)) answer({ text: "ok" });
    await flush();
    expect(d.said).toHaveLength(2);
    expect(stopHeld(d.store, sum.key)).toBe(false);
  });

  it("tells how each part ended, its answer cut", () => {
    const part = (i: number, more: Partial<ErisTask>): ErisTask => ({
      key: i + 1,
      n: 2,
      line: `part ${i}`,
      spoken: false,
      state: "done",
      startedAt: 0,
      calls: 0,
      part: { of: 1, i },
      ...more,
    });
    const text = sumText("tidy", [
      part(1, { reply: "x".repeat(700) }),
      part(2, { state: "stopped" }),
    ]);
    expect(text).toContain('2-1 "part 1" (done): ');
    expect(text).toContain("…");
    expect(text).toContain('2-2 "part 2" (stopped by the person)');
  });
});

describe("desk.eris.split", () => {
  function mounted(caller: () => TaskHandle | undefined) {
    const d = desk();
    let run: ((args: unknown) => Promise<SplitAnswer>) | undefined;
    const define = vi.fn((id: string, spec: { run: (args: unknown) => Promise<SplitAnswer> }) => {
      expect(id).toBe(SPLIT_COMMAND);
      run = spec.run;
      return () => {};
    });
    const ctx = { ...d.ctx, runtime: { commands: { define } } } as unknown as Parameters<
      typeof mountSplit
    >[0];
    mountSplit(ctx, { caller: async () => caller(), track: d.track, say: d.say });
    return { ...d, call: (args: unknown) => (run as NonNullable<typeof run>)(args) };
  }

  it("starts the parts and answers at once", async () => {
    let head: TaskHandle | undefined;
    const d = mounted(() => head);
    head = d.head;
    const answer = await d.call({ parts: pieces(2) });
    expect(answer).toMatchObject({ split: true, parts: ["1-1", "1-2"] });
    expect(d.said).toHaveLength(2);
    // Split once: a second call splits nothing more.
    expect(await d.call({ parts: pieces(2) })).toMatchObject({ split: false });
  });

  it("splits nothing for a part, a turn it cannot tell, or too few parts", async () => {
    let caller: TaskHandle | undefined;
    const d = mounted(() => caller);
    expect(await d.call({ parts: pieces(2) })).toMatchObject({ split: false });
    caller = d.head;
    expect(await d.call({ parts: pieces(1) })).toMatchObject({ split: false });
    caller = d.track("a part", { line: 1, n: 1, part: 1 });
    expect(await d.call({ parts: pieces(2) })).toMatchObject({
      split: false,
      say: expect.stringContaining("a part already"),
    });
  });
});

it("keeps early results through unrelated requests", async () => {
  const d = desk();
  split(d.ctx, d, { handle: d.head, task: d.get(1) }, pieces(3));
  d.head.end({ text: "started" });
  d.answers[0]?.({ text: "unique-first-result" });
  for (let i = 0; i < 6; i++) d.track(`another request ${i}`).end({ text: "done" });
  d.answers[1]?.({ text: "second-result" });
  d.answers[2]?.({ text: "third-result" });
  await flush();
  expect(d.said[3]).toContain("unique-first-result");
});

it("fits all five parts and the last worker in the bridge text budget", () => {
  const d = desk();
  const results = Array.from({ length: 16 }, (_, i) =>
    JSON.stringify({ id: `worker-${i + 1}`, result: "a".repeat(1200) }),
  ).join("\n");
  const many = Array.from({ length: 5 }, (_, i) => ({
    ...d.get(1),
    part: { of: 1, i: i + 1 },
    results,
    checked: [{ part: "files", state: "met" as const, evidence: "x".repeat(300) }],
  }));
  const prompt = sumText("A".repeat(300), many);
  expect([...prompt].length).toBeLessThanOrEqual(8000);
  expect(prompt.match(/worker-16/g)).toHaveLength(5);
});
