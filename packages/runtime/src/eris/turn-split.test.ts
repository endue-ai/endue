// @vitest-environment jsdom
// A request she splits (ADR 0781): her call of desk.eris.split in a turn starts its parts as quiet
// lines of that turn's line, and once they all ended the sum runs and she says its answer.
import { describe, expect, it, vi } from "vitest";
import type { BrainReply, BrainTurnHooks } from "../bridge/types";
import * as metrics from "../metrics/count";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { answerNow } from "./task-after";
import { controlTask } from "./task-control";
import { SPLIT_COMMAND } from "./task-split";
import { mountTurns } from "./turn";

type Watcher = (run: { id: string; args: unknown; caller: string }) => unknown;
type Run = (args: unknown) => Promise<unknown>;

function desk() {
  const store = new Store(emptyState("en"));
  const watchers: Watcher[] = [];
  const commands = new Map<string, Run>();
  const lines: string[] = [];
  const replies: Array<(reply: BrainReply) => void> = [];
  const say = vi.fn(
    (text: string, _step: unknown, _desk: unknown, hooks?: BrainTurnHooks) =>
      new Promise<BrainReply>((resolve) => {
        lines.push(text);
        hooks?.started?.(`p${lines.length}`);
        replies.push(resolve);
      }),
  );
  const told = vi.fn();
  const ctx = {
    store,
    platform: "mac",
    ticker: { now: () => 0, after: () => () => undefined },
    bridge: { brain: { say, stop: vi.fn() }, studio: { open: vi.fn() } },
    eris: { setState: vi.fn(), say: told },
    runtime: {
      commands: {
        watchRuns: (w: Watcher) => {
          watchers.push(w);
          return () => undefined;
        },
        define: (id: string, spec: { run: Run }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const t = mountTurns(ctx);
  document.body.append(t.card.el);
  /** The desk runs `id` as her call with `args`, as it does: its watchers first, then the command. */
  const call = (id: string, args: unknown) => {
    for (const w of watchers) w({ id, args, caller: "agent:eris" });
    return (commands.get(id) as Run)(args);
  };
  return { t, ctx, store, lines, replies, told, call, commands };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("a request she splits (ADR 0781)", () => {
  it("runs its parts in its line, then sums them up in her voice", async () => {
    const d = desk();
    expect(d.commands.has(SPLIT_COMMAND)).toBe(true);
    const head = d.t.begin("tidy three folders and sum each up");
    head.hooks.started?.("t1");
    head.step({ kind: "tool", callId: "c1", command: SPLIT_COMMAND, provider: "desk" });
    const answer = await d.call(SPLIT_COMMAND, {
      parts: [
        { title: "Documents", line: "tidy Documents, then sum it up" },
        { title: "Downloads", line: "tidy Downloads, then sum it up" },
      ],
    });
    expect(answer).toMatchObject({ split: true, parts: ["1-1", "1-2"] });
    expect(d.lines).toHaveLength(2);
    expect(d.lines[0]).toContain("tidy Documents, then sum it up");
    head.end({ text: "I split it in two." });
    const tasks = d.store.get().erisTasks;
    expect(tasks.map((x) => [x.line, x.n, x.part?.i, x.sums, x.turnId])).toEqual([
      ["tidy three folders and sum each up", 1, undefined, undefined, "t1"],
      ["Documents", 1, 1, undefined, "p1"],
      ["Downloads", 1, 2, undefined, "p2"],
      ["Sum up the parts", 1, undefined, true, undefined],
    ]);
    d.replies[0]?.({ text: "12 files moved" });
    d.replies[1]?.({ text: "Nothing to move" });
    await flush();
    expect(d.lines).toHaveLength(3);
    expect(d.lines[2]).toContain('1-1 "Documents" (done): 12 files moved');
    d.replies[2]?.({ text: "Documents is tidy; Downloads had nothing." });
    await flush();
    expect(d.told).toHaveBeenCalledWith("Documents is tidy; Downloads had nothing.", undefined);
    expect(d.store.get().erisTasks.every((x) => x.state === "done")).toBe(true);
  });

  it("splits nothing for a call the desk cannot tie to a turn of hers", async () => {
    const d = desk();
    const answer = await d.commands.get(SPLIT_COMMAND)?.({
      parts: [
        { title: "a", line: "do a" },
        { title: "b", line: "do b" },
      ],
    });
    expect(answer).toMatchObject({ split: false });
    expect(d.lines).toHaveLength(0);
  });
});

it("waits for worker results before reporting completion and joining a follow-up", async () => {
  const d = desk();
  const count = vi.spyOn(metrics, "countMetric");
  try {
    const head = d.t.begin("Prepare the brief");
    head.hooks.started?.("t1");
    head.step({ kind: "tool", callId: "c1", command: SPLIT_COMMAND, provider: "desk" });
    await d.call(SPLIT_COMMAND, {
      parts: [
        { title: "Mail", line: "Read mail" },
        { title: "Calendar", line: "Read calendar" },
      ],
    });
    const worker = {
      id: "batch-1-1",
      batch: "batch-1",
      agent: "codex",
      source: "local" as const,
      name: "Codex",
      task: "Read mail",
      state: "running" as const,
      text: "",
    };
    d.store.set({
      helpers: [worker],
      erisTasks: d.store
        .get()
        .erisTasks.map((t) => (t.part?.i === 1 ? { ...t, batches: ["batch-1"] } : t)),
    });
    head.end({ text: "I split it" });
    d.replies[0]?.({ text: "Receipt only" });
    d.replies[1]?.({ text: "One meeting" });
    await flush();
    expect(count.mock.calls.map((c) => c[1])).not.toContain("request.done");
    expect(answerNow(d.store.get().erisTasks, "t1")).toBeUndefined();
    expect(d.lines).toHaveLength(2);
    expect(await controlTask(d.ctx, "1번 끝나면 보고서 만들어 줘")).toBeTruthy();
    d.store.set({ helpers: [{ ...worker, state: "done", text: "Two messages" }] });
    await flush();
    expect(d.lines).toHaveLength(3);
    expect(d.lines[2]).toContain("Two messages");
    expect(d.lines[2]).not.toContain("Receipt only");
    d.replies[2]?.({ text: "Final brief" });
    await flush();
    expect(count.mock.calls.filter((c) => c[1] === "request.done")).toHaveLength(1);
    expect(d.lines[3]).toContain("보고서");
    expect(d.lines[3]).toContain("Final brief");
  } finally {
    count.mockRestore();
    d.t.dispose();
  }
});

it("measures the first work after speech and withholds a dependent action on partial failure", async () => {
  const d = desk();
  const timed = vi.spyOn(metrics, "timeMetric");
  const counted = vi.spyOn(metrics, "countMetric");
  let now = 1100;
  d.ctx.ticker.now = () => now;
  try {
    const head = d.t.begin("Prepare the brief", [], true, 100);
    head.hooks.started?.("h");
    head.step({ kind: "tool", callId: "c", command: SPLIT_COMMAND, provider: "desk" });
    await d.call(SPLIT_COMMAND, {
      parts: [
        { title: "Mail", line: "Read mail" },
        { title: "Calendar", line: "Read calendar" },
      ],
    });
    head.end({ text: "Receipt" });
    expect(timed).not.toHaveBeenCalled();
    now = 1500;
    const say = vi.mocked(d.ctx.bridge.brain.say);
    say.mock.calls[0]?.[1]?.({ kind: "tool", callId: "a", command: "mail.read", provider: "mail" });
    expect(timed.mock.calls.map((c) => c.slice(1))).toEqual([["first-action", 1400]]);
    expect(await controlTask(d.ctx, "1번 끝나면 보내 줘")).toBeTruthy();
    d.replies[0]?.({ text: "Failed", reason: "failed" });
    d.replies[1]?.({ text: "Monday" });
    await flush();
    expect(d.lines[2]).toContain("failed");
    d.replies[2]?.({ text: "Partial result" });
    await flush();
    expect(d.lines).toHaveLength(3);
    expect(counted.mock.calls.map((c) => c[1])).not.toContain("request.done");
    expect(counted.mock.calls.map((c) => c[1])).toContain("request.failed");
  } finally {
    timed.mockRestore();
    counted.mockRestore();
    d.t.dispose();
  }
});
