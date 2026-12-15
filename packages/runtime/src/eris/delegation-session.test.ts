// A delegated task that continues a Claude Code or Codex session (CX-02, #1487): read-only through
// desk.agents.ask, changing files through desk.agents.work, one writer per session, and the row
// keeps the session its run works in.
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalAgentEvent, LocalAsk } from "../bridge/local-agent-types";
import type { KeptTask, KeptWork } from "../bridge/types";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineDelegation } from "./delegation";

const SESSION = "5b1c2d3e-0000-4000-8000-000000000001";
const CODEX = "019a7f00-0000-4000-8000-000000000001";

/** The core's runs: `ask` starts one in the session it names (a fork gets a new one later). */
function core() {
  const listeners = new Set<(event: LocalAgentEvent) => void>();
  let runs: LocalAgentRun[] = [];
  let next = 0;
  const tell = (runId: string, data: Partial<{ sessionId: string }> = {}) => {
    const run = runs.find((r) => r.runId === runId) as LocalAgentRun;
    const kind = run.state === "running" ? (data.sessionId ? "text" : "started") : run.state;
    const step = data.sessionId
      ? { runId, agent: run.agent, kind, ...data }
      : { runId, agent: run.agent, kind, run };
    for (const hear of listeners) hear({ kind: "run", data: step } as LocalAgentEvent);
  };
  const bridge = {
    list: vi.fn(async () => []),
    ask: vi.fn(async (ask: LocalAsk) => {
      const run: LocalAgentRun = {
        runId: `run-${++next}`,
        agent: ask.agent,
        caller: "agent:eris",
        prompt: ask.prompt,
        cwd: "~",
        access: ask.access ?? "read-only",
        state: "running",
        startedAt: "2026-12-15T09:00:00Z",
        text: "",
        tools: 0,
        ...(ask.sessionId && !ask.fork ? { sessionId: ask.sessionId } : {}),
      };
      runs = [run, ...runs];
      tell(run.runId);
      return run;
    }),
    runs: vi.fn(async () => runs),
    stop: vi.fn(),
    onEvent: (hear: (event: LocalAgentEvent) => void) => {
      listeners.add(hear);
      return () => listeners.delete(hear);
    },
  };
  const end = (runId: string, patch: Partial<LocalAgentRun>) => {
    runs = runs.map((r) => (r.runId === runId ? { ...r, ...patch } : r));
    tell(runId);
  };
  return { bridge, end, say: (runId: string, sessionId: string) => tell(runId, { sessionId }) };
}

const found = (id: "claude" | "codex", program = true): LocalAgent => ({
  id,
  name: id === "claude" ? "Claude Code" : "Codex",
  vendor: "",
  ...(program ? { program: `/usr/local/bin/${id}` } : {}),
  sessions: 0,
  archived: 0,
  imported: 0,
  running: 0,
});

function desk(agents = [found("claude"), found("codex")]) {
  const local = core();
  const commands = new Map<string, CommandSpec>();
  // desk.agents.ask and desk.agents.work as the runtime defines them, answered later than these
  // tests look: the core's agents.ask, read-only or with agent access.
  const run = vi.fn((id: string, args?: unknown) => {
    const { agent, prompt, sessionId, fork, folder } = args as LocalAsk & { folder?: string };
    if (id === "desk.agents.ask" || id === "desk.agents.work")
      void local.bridge.ask({
        agent,
        prompt,
        ...(sessionId ? { sessionId } : {}),
        ...(fork ? { fork } : {}),
        ...(folder ? { cwd: folder } : {}),
        access: id === "desk.agents.work" ? "agent" : "read-only",
      });
    return new Promise(() => undefined);
  });
  let tasks: KeptTask[] = [];
  const kept = {
    save: vi.fn(async (saved: readonly KeptTask[]) => {
      tasks = [...saved, ...tasks.filter((t) => !saved.some((s) => s.id === t.id))];
    }),
    list: vi.fn(async () => ({ tasks })),
    clear: vi.fn(async () => 0),
    cutTurn: vi.fn(async () => null),
  } as KeptWork;
  const store = new Store({ ...emptyState("en"), localAgents: agents });
  const values: Record<string, unknown> = {};
  const ctx = {
    store,
    bridge: {
      brain: { kept },
      localAgents: local.bridge,
      storage: {
        get: async (key: string) => values[key],
        set: async (key: string, value: unknown) => {
          values[key] = value;
        },
      },
    },
    runtime: {
      commands: {
        run,
        define: (id: string, spec: CommandSpec) => {
          commands.set(id, spec);
          return () => commands.delete(id);
        },
      },
      notify: vi.fn(),
      settings: { get: (_key: string, fallback?: unknown) => fallback },
    },
  } as unknown as ShellCtx;
  defineDelegation(ctx, vi.fn());
  const delegate = (...list: Record<string, unknown>[]) =>
    Promise.resolve().then(() =>
      commands
        .get("desk.eris.delegate")
        ?.run({ tasks: list.map((t) => ({ source: "local", ...t })) }, { caller: "agent:eris" }),
    );
  const row = (id: string) => store.get().helpers.find((h) => h.id === id);
  return { local, run, store, delegate, row };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("a delegated task that continues a session", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks read-only in the session's own folder, and keeps the session the run says", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Why does it fail?", session: SESSION });
    await flush();
    expect(d.run).toHaveBeenCalledWith(
      "desk.agents.ask",
      { agent: "claude", prompt: "Why does it fail?", sessionId: SESSION },
      "agent:eris",
    );
    d.local.end("run-1", { state: "done", text: "A race." });
    await flush();
    expect(d.row("batch-1-1")).toMatchObject({
      state: "done",
      session: SESSION,
      sessionId: SESSION,
    });
  });

  it("forks a Codex session, and the row keeps the copy's session as soon as the run says it", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "codex", task: "Try streams", session: CODEX, fork: true });
    await flush();
    expect(d.run).toHaveBeenCalledWith(
      "desk.agents.ask",
      { agent: "codex", prompt: "Try streams", sessionId: CODEX, fork: true },
      "agent:eris",
    );
    d.local.say("run-1", "019a7f00-fork");
    await flush();
    expect(d.row("batch-1-1")).toMatchObject({ state: "running", sessionId: "019a7f00-fork" });
  });

  it("hands work that changes files to desk.agents.work, which the person approves", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Fix it", session: SESSION, changeFiles: true });
    await flush();
    expect(d.run).toHaveBeenCalledWith(
      "desk.agents.work",
      { agent: "claude", prompt: "Fix it", sessionId: SESSION },
      "agent:eris",
    );
    expect(d.local.bridge.ask).toHaveBeenLastCalledWith(
      expect.objectContaining({ sessionId: SESSION, access: "agent" }),
    );
  });

  it("refuses a second writer of a session, but not a fork or a task that waits for the first", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Fix it", session: SESSION, changeFiles: true });
    await flush();
    await expect(d.delegate({ agent: "claude", task: "Also", session: SESSION })).rejects.toThrow(
      /batch-1-1/,
    );
    await expect(
      d.delegate(
        { agent: "codex", task: "One", session: CODEX },
        { agent: "codex", task: "Two", session: CODEX },
      ),
    ).rejects.toThrow(/after/);
    await d.delegate(
      { agent: "codex", task: "One", session: CODEX },
      { agent: "codex", task: "Two", session: CODEX, after: [1] },
      { agent: "codex", task: "Copy", session: CODEX, fork: true },
    );
    // A run of the person's own in a session holds it too.
    const theirs = { runId: "r-9", agent: "codex", state: "running", sessionId: "019a7f00-mine" };
    d.store.set({ localRuns: [theirs as never] });
    await expect(
      d.delegate({ agent: "codex", task: "Go", session: "019a7f00-mine" }),
    ).rejects.toThrow(/r-9/);
  });

  it("refuses a session for a program the core does not run, and a fork that is not Codex's", async () => {
    const d = desk();
    await flush();
    await expect(d.delegate({ agent: "gemini", task: "Go", session: SESSION })).rejects.toThrow(
      /session/,
    );
    const endue = { source: "endue", agent: "helper", task: "Go", session: SESSION };
    await expect(d.delegate(endue)).rejects.toThrow(/session/);
    await expect(
      d.delegate({ agent: "claude", task: "Go", session: SESSION, fork: true }),
    ).rejects.toThrow(/fork/);
  });

  it("fails a session task when the program is not found, without starting anything", async () => {
    const d = desk([found("claude", false)]);
    await flush();
    await d.delegate({ agent: "claude", task: "Go on", session: SESSION });
    await flush();
    expect(d.row("batch-1-1")).toMatchObject({ state: "failed" });
    expect(d.row("batch-1-1")?.text).toMatch(/not found/);
    expect(d.run).not.toHaveBeenCalled();
  });
});
