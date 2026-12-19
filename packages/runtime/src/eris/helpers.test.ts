import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineDelegation } from "./delegation";
import { workingMoons } from "./satellites";

function desk() {
  const commands = new Map<string, CommandSpec>();
  const pending: Array<{
    start(invocation?: string): void;
    finish(answer: unknown): void;
    fail(error: Error): void;
  }> = [];
  let invocations = 0;
  const run = vi.fn(
    (_id: string, _args: unknown, _caller: string, started?: (invocation: string) => void) =>
      new Promise((finish, fail) =>
        pending.push({
          start: (invocation = `i-${++invocations}`) => started?.(invocation),
          finish,
          fail,
        }),
      ),
  );
  const store = new Store(emptyState("ko"));
  const notify = vi.fn();
  const define = (id: string, spec: CommandSpec) => {
    commands.set(id, spec);
    return () => commands.delete(id);
  };
  const ctx = {
    store,
    ticker: { now: () => 1_000 },
    runtime: { commands: { run, define }, notify },
  } as unknown as ShellCtx;
  const show = vi.fn();
  const off = defineDelegation(ctx, show);
  const invoke = (id: string, args: unknown, caller = "agent:eris") =>
    commands.get(id)?.run(args, { caller });
  return { run, pending, store, notify, invoke, off, show };
}

const local = { source: "local", agent: "codex", task: "Read the notes" };
const cloud = { source: "endue", agent: "ag_mina", task: "Summarize today's agenda" };
const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("Eris coordinates background work", () => {
  it("returns a receipt while independent workers run, then relays each real result", async () => {
    const d = desk();
    const receipt = await d.invoke("desk.eris.delegate", { tasks: [local, cloud] });
    expect(receipt).toMatchObject({ tasks: [{ state: "queued" }, { state: "queued" }] });
    await flush();
    expect(d.run.mock.calls.map(([id, , from]) => [id, from])).toEqual([
      ["endue.local-agents.ask", "agent:eris"],
      ["desk.endue.ask", "agent:eris"],
    ]);
    expect(workingMoons(d.store.get())).toHaveLength(0);
    for (const work of d.pending) work.start();
    expect(workingMoons(d.store.get())).toHaveLength(2);
    d.pending[1]?.finish({
      agentId: "ag_mina",
      state: "needsInput",
      conversationId: "c1",
      conversationUrl: "https://endue.ai/agents/ag_mina/conversations/c1",
    });
    await flush();
    expect(workingMoons(d.store.get())).toHaveLength(1);
    d.pending[0]?.finish({ ending: "done", answer: "The notes are ready." });
    await flush();
    expect(workingMoons(d.store.get())).toHaveLength(0);
    const report = await d.invoke("desk.eris.helpers", { show: true });
    expect(JSON.stringify(report)).toContain("The notes are ready.");
    expect(JSON.stringify(report)).toContain("needs_input");
    expect(d.show).toHaveBeenCalled();
    expect(d.notify).toHaveBeenCalledTimes(2);
    d.off();
  });

  it("reads each cloud ending as the bridge spells it, with why a turn did not finish", async () => {
    const d = desk();
    await d.invoke("desk.eris.delegate", {
      tasks: [cloud, { ...cloud, task: "Say hi" }, { ...cloud, task: "Say bye" }],
    });
    await flush();
    const turn = { agentId: "ag_mina", conversationId: "c1" };
    d.pending[0]?.finish({ ...turn, state: "needsInput", message: "May I search the web?" });
    d.pending[1]?.finish({ ...turn, state: "failed", message: "The run timed out." });
    d.pending[2]?.finish({ ...turn, state: "interrupted" });
    await flush();
    expect(d.store.get().helpers.map((row) => [row.state, row.text])).toEqual([
      ["needs_input", "May I search the web?"],
      ["failed", "The run timed out."],
      ["interrupted", ""],
    ]);
    expect(d.notify.mock.calls[0]?.[0]).toMatchObject({ body: "May I search the web?" });
    d.off();
  });

  it("passes prerequisite results only to dependent workers and skips work after failure", async () => {
    const d = desk();
    const task = { ...cloud, after: [1] };
    expect(() => d.invoke("desk.eris.delegate", { tasks: [task] })).toThrow(/earlier/);
    await d.invoke("desk.eris.delegate", { tasks: [local, task, { ...local, after: [2] }] });
    expect(d.run).toHaveBeenCalledTimes(1);
    d.pending[0]?.finish({ ending: "done", answer: "Found three entries." });
    await flush();
    expect(d.run.mock.calls[1]?.[1]).toMatchObject({
      agentId: "ag_mina",
      question: expect.stringContaining("Found three entries."),
    });
    d.pending[1]?.fail(new Error("Cloud offline"));
    await flush();
    expect(d.run).toHaveBeenCalledTimes(2);
    expect(d.store.get().helpers.map((row) => row.state)).toEqual(["done", "failed", "failed"]);
    d.off();
  });

  it("checks every task before starting, preserves the writer approval and bounds concurrency", async () => {
    const d = desk();
    expect(() =>
      d.invoke("desk.eris.delegate", { tasks: [local, { ...cloud, source: "other" }] }),
    ).toThrow();
    expect(() => d.invoke("desk.eris.delegate", { tasks: [local] }, "other.app")).toThrow();
    expect(d.run).not.toHaveBeenCalled();
    await d.invoke("desk.eris.delegate", {
      tasks: [{ ...local, changeFiles: true }, local, local, local, cloud],
    });
    await flush();
    expect(d.run).toHaveBeenCalledTimes(4);
    expect(d.run.mock.calls[0]?.slice(0, 3)).toEqual([
      "endue.local-agents.work",
      { agent: "codex", prompt: local.task },
      "agent:eris",
    ]);
    d.pending[0]?.fail(new Error("Approval declined"));
    await flush();
    expect(d.run).toHaveBeenCalledTimes(5);
    expect(
      d.store
        .get()
        .helpers.some((row) => row.state === "failed" && row.text === "Approval declined"),
    ).toBe(true);
    d.off();
  });

  it("stops a task by the id its receipt gave: a queued one never starts, a running local one through its call", async () => {
    const d = desk();
    const edit = { ...local, changeFiles: true };
    await d.invoke("desk.eris.delegate", { tasks: [edit, { ...cloud, after: [1] }] });
    await expect(d.invoke("desk.eris.stop-task", { id: "batch-9-9" })).rejects.toThrow(/No task/);
    await expect(d.invoke("desk.eris.stop-task", { id: "batch-1-2" })).resolves.toEqual({
      id: "batch-1-2",
      state: "stopped",
    });
    d.pending[0]?.start("i-7");
    const stopping = d.invoke("desk.eris.stop-task", { id: "batch-1-1" });
    await flush();
    expect(d.run.mock.calls[1]?.slice(0, 3)).toEqual([
      "endue.local-agents.stop",
      { invocation: "i-7" },
      "agent:eris",
    ]);
    d.pending[1]?.finish(1);
    await expect(stopping).resolves.toEqual({ id: "batch-1-1", state: "stopping" });
    d.pending[0]?.finish({ ending: "stopped", answer: "" });
    await flush();
    // The task that needed the stopped one never ran.
    expect(d.run).toHaveBeenCalledTimes(2);
    expect(d.store.get().helpers.map((row) => [row.id, row.state])).toEqual([
      ["batch-1-1", "stopped"],
      ["batch-1-2", "stopped"],
    ]);
    await expect(d.invoke("desk.eris.stop-task", { id: "batch-1-1" })).resolves.toEqual({
      id: "batch-1-1",
      state: "stopped",
    });
    await expect(d.invoke("desk.eris.stop-task", { id: "batch-1-1" }, "other.app")).rejects.toThrow(
      /Only Eris/,
    );
    d.off();
  });

  it("stops a local task asked to stop while it waited to start, and says an endue task cannot be", async () => {
    const d = desk();
    await d.invoke("desk.eris.delegate", { tasks: [local, cloud] });
    await flush();
    await expect(d.invoke("desk.eris.stop-task", { id: "batch-1-1" })).resolves.toEqual({
      id: "batch-1-1",
      state: "stopping",
    });
    expect(d.run).toHaveBeenCalledTimes(2);
    d.pending[0]?.start("i-3");
    await flush();
    expect(d.run.mock.calls[2]?.slice(0, 2)).toEqual([
      "endue.local-agents.stop",
      { invocation: "i-3" },
    ]);
    d.pending[1]?.start();
    await expect(d.invoke("desk.eris.stop-task", { id: "batch-1-2" })).rejects.toThrow(
      /endue AI agent/,
    );
    d.off();
  });

  it("refuses to hand work to another agent while one still has it", async () => {
    const d = desk();
    await d.invoke("desk.eris.delegate", { tasks: [local] });
    await flush();
    expect(() =>
      d.invoke("desk.eris.delegate", { tasks: [{ ...local, agent: "claude" }] }),
    ).toThrow(/batch-1-1 .* is still on this work\. Stop it with desk\.eris\.stop-task first/);
    expect(d.run).toHaveBeenCalledTimes(1);
    d.pending[0]?.finish({ ending: "stopped", answer: "" });
    await flush();
    await d.invoke("desk.eris.delegate", { tasks: [{ ...local, agent: "claude" }] });
    expect(d.run).toHaveBeenCalledTimes(2);
    d.off();
  });
});
