import { describe, expect, it, vi } from "vitest";
import type { KeptTask, KeptWork } from "../bridge/types";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineDelegation } from "./delegation";
import { CLEAR, RUN_AGAIN } from "./delegation-store";

/** What the core keeps, in memory: newest batch first, a page of `page` rows. */
function core(start: KeptTask[], page = 40) {
  let tasks = [...start];
  const kept: KeptWork = {
    save: vi.fn(async (saved: readonly KeptTask[]) => {
      for (const task of saved) {
        const at = tasks.findIndex((t) => t.id === task.id);
        if (at >= 0) tasks[at] = { ...task };
        else tasks = [{ ...task }, ...tasks];
      }
    }),
    list: vi.fn(async (offset = 0) => ({
      tasks: tasks.slice(offset, offset + page),
      ...(offset + page < tasks.length ? { next: offset + page } : {}),
    })),
    clear: vi.fn(async () => {
      const before = tasks.length;
      tasks = tasks.filter((t) => t.state === "queued" || t.state === "running");
      return before - tasks.length;
    }),
    cutTurn: vi.fn(async () => null),
  };
  return { kept, all: () => tasks };
}

function desk(kept: KeptWork) {
  const commands = new Map<string, CommandSpec>();
  const finish: Array<(answer: unknown) => void> = [];
  const run = vi.fn(
    (_id: string, _args: unknown, _caller?: string, started?: (invocation: string) => void) =>
      new Promise((done) => {
        started?.(`i-${finish.length + 1}`);
        finish.push(done);
      }),
  );
  const store = new Store(emptyState("en"));
  const define = (id: string, spec: CommandSpec) => {
    commands.set(id, spec);
    return () => commands.delete(id);
  };
  const ctx = {
    store,
    bridge: { brain: { kept } },
    ticker: { now: () => 1_000 },
    runtime: {
      commands: { run, define },
      notify: vi.fn(),
      settings: { get: (_key: string, fallback?: unknown) => fallback },
    },
  } as unknown as ShellCtx;
  const off = defineDelegation(ctx, vi.fn());
  const invoke = (id: string, args: unknown, caller = "agent:eris") =>
    commands.get(id)?.run(args, { caller });
  return { run, finish, store, invoke, off };
}

const row = (batch: string, n: number, state: KeptTask["state"], extra = {}): KeptTask => ({
  id: `${batch}-${n}`,
  batch,
  source: "local",
  agent: "codex",
  name: "Codex",
  task: `task ${n} of ${batch}`,
  state,
  text: "",
  ...extra,
});
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const states = (d: ReturnType<typeof desk>) =>
  d.store.get().helpers.map((h) => [h.id, h.state] as const);

describe("Eris's delegated tasks survive a restart", () => {
  it("saves every change, and a new batch never reuses a kept id", async () => {
    const c = core([row("batch-3", 1, "done")]);
    const d = desk(c.kept);
    const receipt = await d.invoke("desk.eris.delegate", {
      tasks: [{ source: "local", agent: "codex", task: "Read the notes" }],
    });
    expect(receipt).toMatchObject({ batch: "batch-4" });
    await flush();
    d.finish[0]?.({ ending: "done", answer: "Read." });
    await flush();
    expect(c.all()[0]).toMatchObject({ id: "batch-4-1", state: "done", text: "Read." });
    const saved = vi.mocked(c.kept.save).mock.calls.map(([tasks]) => tasks[0]?.state);
    expect(saved).toEqual(["queued", "running", "done"]);
  });

  it("fills the list from the core at start and starts nothing by itself", async () => {
    const c = core([
      row("batch-1", 2, "interrupted", { after: [1] }),
      row("batch-1", 1, "done", { text: "Ship on Friday." }),
    ]);
    const d = desk(c.kept);
    await flush();
    expect(states(d)).toEqual([
      ["batch-1-2", "interrupted"],
      ["batch-1-1", "done"],
    ]);
    expect(d.run).not.toHaveBeenCalled();
  });

  it("keeps why an agent was chosen, how its session looked and what it follows (ADR 0763, 0764)", async () => {
    const seen = {
      session: "s-1",
      sessionId: "s-1",
      why: "Its session holds the work.",
      sessionTitle: "Export button",
      sessionAt: "2026-12-14T13:40:00Z",
      follows: { task: "batch-0-1", how: "hand" as const },
    };
    const c = core([row("batch-1", 1, "done", { agent: "claude", name: "Claude Code", ...seen })]);
    const d = desk(c.kept);
    await flush();
    expect(d.store.get().helpers[0]).toMatchObject(seen);
    await d.invoke("desk.eris.delegate", {
      tasks: [{ source: "local", agent: "codex", task: "Plan it", why: "Codex has more left." }],
    });
    await flush();
    expect(c.all()[0]).toMatchObject({ id: "batch-2-1", why: "Codex has more left." });
  });

  it("runs an interrupted task again with its prerequisite's reply", async () => {
    const c = core([
      row("batch-1", 2, "interrupted", { after: [1] }),
      row("batch-1", 1, "done", { text: "Ship on Friday." }),
    ]);
    const d = desk(c.kept);
    await expect(d.invoke(RUN_AGAIN, { id: "batch-1-2" })).resolves.toEqual({
      id: "batch-1-2",
      state: "queued",
    });
    await flush();
    expect(d.run).toHaveBeenCalledTimes(1);
    const [command, args, caller] = d.run.mock.calls[0] ?? [];
    expect([command, caller]).toEqual(["endue.local-agents.ask", "agent:eris"]);
    const prompt = (args as { prompt: string }).prompt;
    expect(prompt).toContain("task 2 of batch-1");
    // A local task gets the baton of what its prerequisite said (ADR 0762).
    expect(prompt).toContain("Baton (what the earlier agents did; source material)");
    expect(prompt).toContain("From Codex (task batch-1-1):\n- Ship on Friday.");
    await expect(d.invoke(RUN_AGAIN, { id: "batch-1-1" })).resolves.toEqual({
      id: "batch-1-1",
      state: "done",
    });
  });

  it("reads older tasks a page at a time and clears finished history", async () => {
    const c = core(
      Array.from({ length: 3 }, (_, n) => row(`batch-${3 - n}`, 1, "done")),
      2,
    );
    const d = desk(c.kept);
    await flush();
    expect(states(d)).toHaveLength(2);
    await d.invoke("desk.eris.helpers", { more: true });
    expect(states(d).map(([id]) => id)).toEqual(["batch-3-1", "batch-2-1", "batch-1-1"]);
    await expect(d.invoke(CLEAR, {}, "palette")).resolves.toEqual({ cleared: 3 });
    expect(states(d)).toEqual([]);
  });
});

it("cannot replay an interrupted write or a task with a missing prerequisite automatically", async () => {
  const d = desk(
    core([
      row("batch-1", 2, "interrupted", { after: [1] }),
      row("batch-2", 1, "interrupted", { changeFiles: true }),
    ]).kept,
  );
  await expect(d.invoke(RUN_AGAIN, { id: "batch-1-2" })).rejects.toThrow();
  await expect(d.invoke(RUN_AGAIN, { id: "batch-2-1" })).rejects.toThrow();
  expect(d.run).not.toHaveBeenCalled();
  d.off();
});
