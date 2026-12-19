import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalAgentEvent, LocalAsk } from "../bridge/local-agent-types";
import type { KeptTask, KeptWork } from "../bridge/types";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineDelegation, STOP_TASK } from "./delegation";
import { RUN_AGAIN } from "./delegation-store";

/** The key the runtime keeps each task's run under, as delegation-local.ts names it. */
const RUNS_KEY = "desk.eris.delegation-runs";

/** What the core keeps of Eris's tasks, in memory. */
function core(start: KeptTask[]) {
  let tasks = [...start];
  const kept: KeptWork = {
    save: vi.fn(async (saved: readonly KeptTask[]) => {
      for (const task of saved) {
        const at = tasks.findIndex((t) => t.id === task.id);
        if (at >= 0) tasks[at] = { ...task };
        else tasks = [{ ...task }, ...tasks];
      }
    }),
    list: vi.fn(async () => ({ tasks })),
    clear: vi.fn(async () => 0),
    cutTurn: vi.fn(async () => null),
  };
  return { kept, all: () => tasks };
}

/** The core's runs of agents.ask: `ask` starts one, `end` ends it with or without its event. */
function runs(listed: LocalAgentRun[] = []) {
  let all = [...listed];
  const listeners = new Set<(event: LocalAgentEvent) => void>();
  let next = 10;
  const end = (runId: string, patch: Partial<LocalAgentRun>, told = true) => {
    all = all.map((r) => (r.runId === runId ? { ...r, ...patch } : r));
    const run = all.find((r) => r.runId === runId);
    if (!run || !told) return;
    const kind = run.state === "running" ? "started" : run.state;
    for (const hear of listeners)
      hear({ kind: "run", data: { runId, agent: run.agent, kind, run } });
  };
  const bridge = {
    list: vi.fn(async () => []),
    ask: vi.fn(async (ask: LocalAsk) => {
      const run = started(`run-${++next}`, ask.agent, ask.prompt);
      all = [run, ...all];
      // The core says the run started before it answers.
      end(run.runId, {});
      return run;
    }),
    runs: vi.fn(async () => all),
    stop: vi.fn(async (runId: string) => {
      end(runId, { state: "stopped" });
      return all.find((r) => r.runId === runId) as LocalAgentRun;
    }),
    onEvent: (hear: (event: LocalAgentEvent) => void) => {
      listeners.add(hear);
      return () => listeners.delete(hear);
    },
  };
  return { bridge, end };
}

const started = (runId: string, agent: "claude" | "codex", prompt: string): LocalAgentRun => ({
  runId,
  agent,
  caller: "desk",
  prompt,
  cwd: "~",
  access: "read-only",
  state: "running",
  startedAt: "2026-12-11T09:00:00Z",
  text: "",
  tools: 0,
  pid: 4242,
});

const found = (id: "claude" | "codex"): LocalAgent => ({
  id,
  name: id === "claude" ? "Claude Code" : "Codex",
  vendor: "",
  program: `/usr/local/bin/${id}`,
  sessions: 0,
  archived: 0,
  imported: 0,
  running: 0,
});

function desk(
  kept: KeptWork,
  local: ReturnType<typeof runs>,
  saved: Record<string, unknown> = {},
  refused?: string,
) {
  const commands = new Map<string, CommandSpec>();
  // desk.agents.ask as the runtime defines it: refused outside Eris's allowlist, else the core's
  // agents.ask, read-only in `folder`, answered once the run ends (later than these tests look).
  const run = vi.fn((id: string, args?: unknown, _caller?: string, _started?: unknown) => {
    if (id === "desk.agents.ask") {
      if (refused) return Promise.reject(new Error(refused));
      const { agent, prompt, folder } = args as {
        agent: "claude" | "codex";
        prompt: string;
        folder?: string;
      };
      void local.bridge.ask({
        agent,
        prompt,
        ...(folder ? { cwd: folder } : {}),
        access: "read-only",
      });
    }
    return new Promise(() => undefined);
  });
  const store = new Store({ ...emptyState("en"), localAgents: [found("claude"), found("codex")] });
  const notify = vi.fn();
  const storage = {
    values: { ...saved } as Record<string, unknown>,
    get: vi.fn(async (key: string) => storage.values[key]),
    set: vi.fn(async (key: string, value: unknown) => {
      storage.values[key] = value;
    }),
  };
  const settings: Record<string, unknown> = { "endue.local-agents.folder": "~/work" };
  const define = (id: string, spec: CommandSpec) => {
    commands.set(id, spec);
    return () => commands.delete(id);
  };
  const ctx = {
    store,
    bridge: { brain: { kept }, localAgents: local.bridge, storage },
    ticker: { now: () => 1_000 },
    runtime: {
      commands: { run, define },
      notify,
      settings: { get: (key: string, fallback?: unknown) => settings[key] ?? fallback },
    },
  } as unknown as ShellCtx;
  const off = defineDelegation(ctx, vi.fn());
  const invoke = (id: string, args: unknown, caller = "agent:eris") =>
    commands.get(id)?.run(args, { caller });
  return { run, store, notify, storage, invoke, off };
}

const row = (n: number, state: KeptTask["state"], extra = {}): KeptTask => ({
  id: `batch-1-${n}`,
  batch: "batch-1",
  source: "local",
  agent: "codex",
  name: "Codex",
  task: `task ${n}`,
  state,
  text: "",
  ...extra,
});
const flush = () => vi.advanceTimersByTimeAsync(0);
const stateOf = (d: ReturnType<typeof desk>, id: string) =>
  d.store.get().helpers.find((h) => h.id === id)?.state;

describe("a delegated task whose run outlives the desk", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs a read-only Codex task in the core, in the work folder, and keeps its run while it runs", async () => {
    const c = core([]);
    const local = runs();
    const d = desk(c.kept, local);
    await flush();
    await d.invoke("desk.eris.delegate", {
      tasks: [{ source: "local", agent: "codex", task: "Read the notes", folder: "api" }],
    });
    await flush();
    // Handed over as Eris, as every worker is, so her allowlist and the perm log apply.
    expect(d.run).toHaveBeenCalledWith(
      "desk.agents.ask",
      { agent: "codex", prompt: "Read the notes", folder: "~/work/api" },
      "agent:eris",
    );
    expect(local.bridge.ask).toHaveBeenCalledWith({
      agent: "codex",
      prompt: "Read the notes",
      cwd: "~/work/api",
      access: "read-only",
    });
    expect(stateOf(d, "batch-1-1")).toBe("running");
    expect(d.storage.values[RUNS_KEY]).toEqual({ "batch-1-1": "run-11" });

    local.end("run-11", { state: "done", text: "The notes are ready." });
    await flush();
    expect(c.all()[0]).toMatchObject({
      id: "batch-1-1",
      state: "done",
      text: "The notes are ready.",
    });
    expect(d.notify).toHaveBeenCalledTimes(1);
    expect(d.storage.values[RUNS_KEY]).toEqual({});
  });

  it("joins a task whose run is still going: running, no Run again, and its answer as usual", async () => {
    const c = core([row(2, "interrupted", { after: [1] }), row(1, "interrupted")]);
    const local = runs([started("run-7", "codex", "task 1")]);
    const d = desk(c.kept, local, { [RUNS_KEY]: { "batch-1-1": "run-7" } });
    await flush();
    expect(stateOf(d, "batch-1-1")).toBe("running");
    expect(stateOf(d, "batch-1-2")).toBe("interrupted");
    expect(c.all().find((t) => t.id === "batch-1-1")?.state).toBe("running");
    await expect(d.invoke(RUN_AGAIN, { id: "batch-1-1" })).resolves.toEqual({
      id: "batch-1-1",
      state: "running",
    });
    await flush();
    expect(local.bridge.ask).not.toHaveBeenCalled();
    expect(d.run).not.toHaveBeenCalled();

    // A joined run says nothing on agents.run: its end is read from agents.runs.
    local.end("run-7", { state: "done", text: "Read." }, false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(c.all().find((t) => t.id === "batch-1-1")).toMatchObject({
      state: "done",
      text: "Read.",
    });
    expect(d.notify).toHaveBeenCalledTimes(1);
    expect(d.storage.values[RUNS_KEY]).toEqual({});
    d.off();
  });

  it("leaves a task interrupted when its run ended while the desk was closed", async () => {
    const c = core([row(1, "interrupted")]);
    const local = runs();
    const d = desk(c.kept, local, { [RUNS_KEY]: { "batch-1-1": "run-7" } });
    await flush();
    expect(stateOf(d, "batch-1-1")).toBe("interrupted");
    expect(d.storage.values[RUNS_KEY]).toEqual({});
    await expect(d.invoke(RUN_AGAIN, { id: "batch-1-1" })).resolves.toEqual({
      id: "batch-1-1",
      state: "queued",
    });
    await flush();
    expect(local.bridge.ask).toHaveBeenCalledTimes(1);
    d.off();
  });

  it("stops a joined task's run", async () => {
    const c = core([row(1, "interrupted")]);
    const local = runs([started("run-7", "codex", "task 1")]);
    const d = desk(c.kept, local, { [RUNS_KEY]: { "batch-1-1": "run-7" } });
    await flush();
    await expect(d.invoke(STOP_TASK, { id: "batch-1-1" })).resolves.toEqual({
      id: "batch-1-1",
      state: "stopping",
    });
    expect(local.bridge.stop).toHaveBeenCalledWith("run-7");
    await flush();
    expect(stateOf(d, "batch-1-1")).toBe("stopped");
    d.off();
  });

  it("fails a task Eris may not hand over, as her call is refused, and starts nothing", async () => {
    const c = core([]);
    const local = runs();
    const d = desk(c.kept, local, {}, "outside agent:eris's allowlist");
    await flush();
    await d.invoke("desk.eris.delegate", {
      tasks: [{ source: "local", agent: "claude", task: "Read the notes" }],
    });
    await flush();
    expect(local.bridge.ask).not.toHaveBeenCalled();
    expect(c.all()[0]).toMatchObject({
      id: "batch-1-1",
      state: "failed",
      text: "outside agent:eris's allowlist",
    });
    expect(d.storage.values[RUNS_KEY] ?? {}).toEqual({});
    d.off();
  });

  it("keeps the Local agents app's way for work that changes files and for other programs", async () => {
    const c = core([]);
    const local = runs();
    const d = desk(c.kept, local);
    await flush();
    await d.invoke("desk.eris.delegate", {
      tasks: [
        { source: "local", agent: "codex", task: "Fix the build", changeFiles: true },
        { source: "local", agent: "gemini", task: "Read the notes" },
      ],
    });
    await flush();
    expect(d.run.mock.calls.map(([id]) => id)).toEqual([
      "endue.local-agents.work",
      "endue.local-agents.ask",
    ]);
    expect(local.bridge.ask).not.toHaveBeenCalled();
    d.off();
  });
});
