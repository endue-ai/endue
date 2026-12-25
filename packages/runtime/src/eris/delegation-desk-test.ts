/**
 * A desk for the delegation tests (not a test itself): the core's runs of agents.ask, read by
 * desk.agents.ask and desk.agents.work as the runtime defines them, the kept tasks, and
 * desk.eris.delegate defined on it.
 */
import type {
  LocalAgent,
  LocalAgentMessage,
  LocalAgentRun,
  LocalAgentSession,
} from "@endue-ai/bridge";
import { vi } from "vitest";
import type { LocalAgentEvent, LocalAsk } from "../bridge/local-agent-types";
import type { KeptTask, KeptWork } from "../bridge/types";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineDelegation } from "./delegation";

/** The core's runs: `ask` starts one in the session it names (a fork gets a new one later). */
function core(
  transcripts: Record<string, unknown>,
  agents: LocalAgent[],
  sessions: Partial<Record<string, LocalAgentSession[]>>,
) {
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
    list: vi.fn(async () => agents),
    sessions: vi.fn(async (agent: string) => {
      const all = sessions[agent] ?? [];
      return { sessions: all, total: all.length };
    }),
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
    stop: vi.fn(async (runId: string) => runs.find((r) => r.runId === runId)),
    transcript: vi.fn(async (_agent: string, sessionId: string) => {
      const read = transcripts[sessionId];
      if (!read) throw new Error(`no session ${sessionId}`);
      return read;
    }),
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

export const found = (id: "claude" | "codex", program = true): LocalAgent => ({
  id,
  name: id === "claude" ? "Claude Code" : "Codex",
  vendor: "",
  ...(program ? { program: `/usr/local/bin/${id}` } : {}),
  sessions: 0,
  archived: 0,
  imported: 0,
  running: 0,
});

export interface DeskOptions {
  agents?: LocalAgent[];
  settings?: Record<string, unknown>;
  /** What agents.sessions lists, by program. */
  sessions?: Partial<Record<string, LocalAgentSession[]>>;
  /** What agents.transcript answers, by session id. */
  transcripts?: Record<
    string,
    {
      session: {
        title: string;
        cwd?: string;
        projectRoot?: string;
        branch?: string;
        updatedAt?: string;
      };
      messages: LocalAgentMessage[];
    }
  >;
}

export function desk(options: DeskOptions = {}) {
  const agents = options.agents ?? [found("claude"), found("codex")];
  const local = core(options.transcripts ?? {}, agents, options.sessions ?? {});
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
    ticker: { now: () => 1_000 },
    runtime: {
      commands: {
        run,
        define: (id: string, spec: CommandSpec) => {
          commands.set(id, spec);
          return () => commands.delete(id);
        },
      },
      notify: vi.fn(),
      settings: {
        get: (key: string, fallback?: unknown) => options.settings?.[key] ?? fallback,
      },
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
  const invoke = (id: string, args: unknown) =>
    Promise.resolve().then(() => commands.get(id)?.run(args, { caller: "agent:eris" }));
  return { ctx, local, run, store, delegate, row, invoke, kept };
}
