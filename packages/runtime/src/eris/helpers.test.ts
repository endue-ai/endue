import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineDelegation } from "./delegation";
import { workingMoons } from "./satellites";

function desk() {
  const commands = new Map<string, CommandSpec>();
  const pending: Array<{ start(): void; finish(answer: unknown): void; fail(error: Error): void }> =
    [];
  const run = vi.fn(
    (_id: string, _args: unknown, _caller: string, start: () => void) =>
      new Promise((finish, fail) => pending.push({ start, finish, fail })),
  );
  const store = new Store(emptyState("ko"));
  const notify = vi.fn();
  const define = (id: string, spec: CommandSpec) => {
    commands.set(id, spec);
    return () => commands.delete(id);
  };
  const ctx = { store, runtime: { commands: { run, define }, notify } } as unknown as ShellCtx;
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
      state: "needs_input",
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
});
