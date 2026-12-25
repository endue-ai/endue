import { describe, expect, it, vi } from "vitest";
import { type LocalStub, localAgentsStub } from "../bridge/local-agents";
import type { CommandCaller, CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { askAndWait, defineLocalAgentCommands } from "./local-agent-commands";
import { schemas } from "./local-agent-schemas";

const ERIS: CommandCaller = { caller: "agent:eris" };

function setup(local: LocalStub = localAgentsStub({ epoch: 0, stepMs: 0 }), waitMs = 1000) {
  const store = new Store(emptyState("en"));
  const defined = new Map<string, CommandSpec>();
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
  };
  const ctx = {
    store,
    bridge: { localAgents: local },
    runtime: { commands },
    wall: () => 0,
  } as unknown as ShellCtx;
  const off = defineLocalAgentCommands(ctx, { waitMs });
  const run = (id: string, args: unknown, from: CommandCaller = ERIS) => {
    const spec = defined.get(id);
    if (!spec) throw new Error(`no ${id}`);
    return Promise.resolve(spec.run(args, from));
  };
  return { store, defined, local, run, off };
}

describe("desk.agents.* as Eris's tools", () => {
  it("offers every tool to agents with a description and an object schema", () => {
    const { defined, off } = setup();
    const tools = [...defined].filter(([, spec]) => spec.agent);
    expect(tools.map(([id]) => id)).toEqual([
      "desk.agents.open",
      "desk.agents.list",
      "desk.agents.sessions",
      "desk.agents.find-session",
      "desk.agents.transcript",
      "desk.agents.import",
      "desk.agents.ask",
      "desk.agents.work",
      "desk.agents.dispatch",
      "desk.agents.runs",
      "desk.agents.accounts",
      "desk.agents.usage",
      "desk.agents.limits",
      "desk.agents.reporter",
    ]);
    for (const [, spec] of tools) {
      expect(spec.owner).toBe("desk");
      expect(spec.agent?.description.length).toBeGreaterThan(40);
      expect(spec.agent?.args).toMatchObject({ type: "object", additionalProperties: false });
    }
    expect(defined.get("desk.agents.import")?.agent?.readOnly).toBeUndefined();
    expect(defined.get("desk.agents.ask")?.agent?.readOnly).toBe(true);
    expect(schemas.dispatch.args.properties).toMatchObject({ tasks: { maxItems: 4 } });
    off();
    expect(defined.size).toBe(0);
  });

  it("finds the sessions that hold a piece of work, read-only, and marks one a run holds", async () => {
    const { defined, run, store, local } = setup();
    expect(defined.get("desk.agents.find-session")?.agent?.readOnly).toBe(true);
    const upload = local.fixture.sessions.find((s) => s.title === "Fix the flaky upload test");
    // Only a running run's session counts as busy.
    const runs = [{ runId: "r1", agent: "claude", state: "running", sessionId: upload?.id }];
    store.set({ localRuns: runs as never });
    const found = (await run("desk.agents.find-session", {
      words: "the flaky upload test",
      folder: "~/work/atlas",
    })) as {
      claude: { sessionId: string; running?: boolean; why: string[] }[];
      codex: unknown[];
    };
    expect(found.claude[0]).toMatchObject({ sessionId: upload?.id, running: true });
    expect(found.claude[0]?.why).toContain("same project");
    expect(found.codex).toEqual([]);
    await expect(run("desk.agents.find-session", { words: " " })).rejects.toThrow(/words/);
    await expect(run("desk.agents.find-session", { words: "x", folder: "work" })).rejects.toThrow(
      /folder/,
    );
  });

  it("offers nothing on a desk without local agents", () => {
    const store = new Store(emptyState("en"));
    const defined = new Map<string, CommandSpec>();
    const commands = { define: (id: string, spec: CommandSpec) => defined.set(id, spec) };
    const ctx = { store, bridge: {}, runtime: { commands } } as unknown as ShellCtx;
    defineLocalAgentCommands(ctx)();
    expect(defined.size).toBe(0);
  });

  it("lists the agents and one agent's sessions, short", async () => {
    const { run } = setup();
    const listed = (await run("desk.agents.list", {})) as { agents: { id: string }[] };
    expect(listed.agents.map((a) => a.id)).toEqual(["claude", "codex"]);
    const page = (await run("desk.agents.sessions", { agent: "claude", from: "archive" })) as {
      sessions: { title: string }[];
      total: number;
    };
    expect(page.total).toBe(2);
    expect(page.sessions[0]?.title).toBe("Spike: drag and drop on the board");
  });

  it("reads a session's turns", async () => {
    const { local, run } = setup();
    const id = local.fixture.sessions[0]?.id;
    const read = (await run("desk.agents.transcript", { agent: "claude", sessionId: id })) as {
      messages: { role: string }[];
    };
    expect(read.messages.map((m) => m.role)).toEqual(["user", "tool", "assistant"]);
    await expect(run("desk.agents.transcript", { agent: "claude" })).rejects.toThrow(/sessionId/);
  });

  it("hands work over read-only whatever the call says, waits for the answer and marks it Eris's", async () => {
    const { store, local, run } = setup();
    const ask = vi.spyOn(local, "ask");
    const done = (await run("desk.agents.ask", {
      agent: "claude",
      prompt: "Run the tests",
      folder: "~/work/app",
      access: "agent",
    })) as { state: string; text: string; runId: string; sessionId: string };
    expect(ask).toHaveBeenLastCalledWith({
      agent: "claude",
      prompt: "Run the tests",
      access: "read-only",
      cwd: "~/work/app",
    });
    expect(done).toMatchObject({ state: "done", runId: "run-1" });
    expect(done.text).toContain("Run the tests");
    expect(done.sessionId).toBeTruthy();
    expect(store.get().erisRuns).toEqual(["run-1"]);
  });

  it("keeps a person's Codex defaults and marks only Eris's translation as hers", async () => {
    const { local, store, run } = setup();
    const ask = vi.spyOn(local, "ask");
    const task = { agent: "codex", prompt: "파란색 영어로 번역하기" };
    await run("desk.agents.ask", task, {});
    expect(ask).toHaveBeenLastCalledWith({ ...task, access: "read-only" });
    expect(store.get().erisRuns).toEqual([]);
    await run("desk.agents.ask", task);
    expect(store.get().erisRuns).toEqual(["run-2"]);
    expect(ask.mock.lastCall?.[0]).toMatchObject({ effort: "low", access: "read-only" });
  });

  it("dispatches several pieces of work at once and gathers every answer", async () => {
    const { local, run } = setup();
    const ask = vi.spyOn(local, "ask");
    const result = (await run("desk.agents.dispatch", {
      tasks: [
        { agent: "claude", prompt: "Review the parser" },
        { agent: "codex", prompt: "Review the parser" },
        { agent: "gemini", prompt: "Review the parser" },
      ],
    }).catch((error: Error) => error)) as Error;
    expect(result.message).toMatch(/claude or codex/);
    expect(ask).not.toHaveBeenCalled();
    const both = (await run("desk.agents.dispatch", {
      tasks: [
        { agent: "claude", prompt: "Review the parser" },
        { agent: "codex", prompt: "Review the parser" },
      ],
    })) as { results: { agent: string; state: string }[] };
    expect(ask).toHaveBeenCalledTimes(2);
    expect(both.results.map((r) => [r.agent, r.state])).toEqual([
      ["claude", "done"],
      ["codex", "done"],
    ]);
  });

  it("answers a run that takes too long as running, and the run goes on", async () => {
    const slow = localAgentsStub({ epoch: 0, stepMs: 50 });
    const { run } = setup(slow, 10);
    const answer = (await run("desk.agents.ask", { agent: "claude", prompt: "Long one" })) as {
      state: string;
      runId: string;
    };
    expect(answer.state).toBe("running");
    await new Promise((resolve) => setTimeout(resolve, 250));
    const runs = (await run("desk.agents.runs", { agent: "claude" })) as {
      runs: { runId: string; state: string }[];
    };
    expect(runs.runs[0]).toMatchObject({ runId: answer.runId, state: "done" });
  });

  it("desk.agents.runs answers a running run's process id, and none once it ended", async () => {
    const { local, run } = setup();
    const done = await local.ask({ agent: "claude", prompt: "Quick", access: "read-only" });
    const running = { ...done, runId: "run-2", state: "running" as const, pid: 48213 };
    const ended = { ...done, runId: "run-1", state: "done" as const };
    const listed = vi.spyOn(local, "runs").mockResolvedValue([running, ended]);
    const { runs } = (await run("desk.agents.runs", {})) as { runs: Record<string, unknown>[] };
    expect(listed).toHaveBeenCalledWith(undefined);
    expect(runs.map((one) => one.runId)).toEqual(["run-2", "run-1"]);
    expect(runs[0]).toMatchObject({ agent: "claude", state: "running", pid: 48213 });
    expect(runs[1]).not.toHaveProperty("pid");
  });

  it("desk.agents.runs answers each run's access, folder and prompt, and ask does not", async () => {
    const { local, run } = setup();
    const done = await local.ask({ agent: "claude", prompt: "Quick", access: "read-only" });
    const running = {
      ...done,
      ...{ runId: "run-2", state: "running" as const, pid: 48213, access: "agent" as const },
      ...{ cwd: "/work/app", prompt: "Fix the build\nthen run the tests" },
    };
    vi.spyOn(local, "runs").mockResolvedValue([running]);
    const { runs } = (await run("desk.agents.runs", {})) as { runs: Record<string, unknown>[] };
    expect(runs[0]).toMatchObject({
      ...{ runId: "run-2", access: "agent", cwd: "/work/app" },
      prompt: "Fix the build\nthen run the tests",
    });
    // What ask answers an agent stays as it was.
    const asked = (await run("desk.agents.ask", { agent: "claude", prompt: "Quick" })) as object;
    expect(asked).not.toHaveProperty("cwd");
    expect(asked).not.toHaveProperty("prompt");
  });

  it("desk.agents.stop ends a run that is going on and refuses one that ended", async () => {
    const { defined, local, run } = setup();
    const done = await local.ask({ agent: "claude", prompt: "Quick", access: "read-only" });
    const running = { ...done, runId: "run-2", state: "running" as const, pid: 48213 };
    vi.spyOn(local, "runs").mockResolvedValue([running, { ...done, state: "done" as const }]);
    const stop = vi
      .spyOn(local, "stop")
      .mockImplementation(async (runId) => ({ ...running, runId, state: "stopped" }));
    expect(await run("desk.agents.stop", { runId: "run-2" }, {})).toMatchObject({
      runId: "run-2",
      state: "stopped",
    });
    expect(stop).toHaveBeenCalledWith("run-2");
    await expect(run("desk.agents.stop", { runId: done.runId }, {})).rejects.toThrow(/ended/);
    await expect(run("desk.agents.stop", { runId: "run-9" }, {})).rejects.toThrow(/run-9/);
    await expect(run("desk.agents.stop", {}, {})).rejects.toThrow(/runId/);
    expect(stop).toHaveBeenCalledTimes(1);
    // A run is the person's to end: no agent is offered this.
    expect(defined.get("desk.agents.stop")?.owner).toBe("desk");
    expect(defined.get("desk.agents.stop")?.agent).toBeUndefined();
  });

  it("imports an agent's archive into the desk", async () => {
    const { run } = setup();
    expect(await run("desk.agents.import", { agent: "codex", from: "archive" })).toEqual({
      imported: 1,
      unchanged: 0,
      failed: 0,
    });
    await expect(run("desk.agents.import", { agent: "codex", from: "desk" })).rejects.toThrow(
      /local or archive/,
    );
  });

  it("hears the steps that come before ask answers", async () => {
    const local = localAgentsStub({ epoch: 0, stepMs: 0 });
    const ask = local.ask.bind(local);
    local.ask = async (request) => {
      const started = await ask(request);
      await new Promise((resolve) => setTimeout(resolve, 20));
      return started;
    };
    const done = await askAndWait(local, { agent: "codex", prompt: "Quick" }, 1000);
    expect(done.state).toBe("done");
  });

  it("desk.agents.usage and desk.agents.accounts are read-only tools over the bridge", async () => {
    const local = localAgentsStub({ epoch: 0, stepMs: 0 });
    const account = {
      agent: "codex" as const,
      id: "2222222222222222",
      label: "~/.codex",
      home: "/home/person/.codex",
      capability: { tokens: true, limits: true, account: false },
    };
    const answer = {
      rows: [
        {
          agent: "codex" as const,
          account: account.id,
          model: "gpt-5.5",
          input: 1750,
          output: 350,
          cacheRead: 550,
          cacheWrite: 0,
          reasoning: 60,
          turns: 5,
          side: 2,
          firstAt: "2026-11-03T16:00:30Z",
          lastAt: "2026-11-04T13:10:00Z",
        },
      ],
      complete: true,
    };
    local.accounts = vi.fn(async () => [account]);
    local.usage = vi.fn(async () => answer);
    const { defined, run } = setup(local);
    for (const id of ["desk.agents.usage", "desk.agents.accounts"]) {
      expect(defined.get(id)?.agent?.readOnly).toBe(true);
      expect(defined.get(id)?.agent?.args).toMatchObject({ type: "object" });
    }
    expect(await run("desk.agents.accounts", {})).toEqual({ accounts: [account] });
    const span = { from: "2026-11-03T00:00:00Z", to: "2026-11-05T00:00:00Z", groupBy: "model" };
    expect(await run("desk.agents.usage", { ...span, agent: "codex" })).toEqual(answer);
    expect(local.usage).toHaveBeenCalledWith({ ...span, agent: "codex" });

    await expect(run("desk.agents.usage", { ...span, groupBy: "week" })).rejects.toThrow(/groupBy/);
    await expect(run("desk.agents.usage", { ...span, from: "yesterday" })).rejects.toThrow(/from/);
    await expect(run("desk.agents.usage", { groupBy: "day" })).rejects.toThrow(/from/);
    await expect(
      run("desk.agents.usage", { ...span, from: "2026-11-03T00:10:00Z" }),
    ).rejects.toThrow(/quarter/);
    await expect(run("desk.agents.usage", { ...span, to: span.from })).rejects.toThrow(/after/);
    expect(local.usage).toHaveBeenCalledTimes(1);
  });

  it("desk.agents.limits and desk.agents.reporter are read-only tools, and install and remove are the person's", async () => {
    const local = localAgentsStub({ epoch: 0, stepMs: 0 });
    const account = "1111111111111111";
    const limits = [
      {
        agent: "codex" as const,
        account: "2222222222222222",
        windows: [
          {
            id: "primary",
            label: "5-hour limit",
            usedPercent: 72.5,
            windowMinutes: 300,
            resetsAt: "2026-11-05T13:20:00Z",
            asOf: "2026-11-05T09:25:00Z",
            source: "session" as const,
            stale: false,
          },
        ],
        capability: { tokens: true, limits: true, account: false },
      },
    ];
    const plan = {
      supported: true,
      installed: false,
      path: "/home/person/.claude/settings.json",
      exists: true,
      before: "{}\n",
      after: '{ "statusLine": { "type": "command", "command": "sh reporter.sh" } }\n',
    };
    local.limits = vi.fn(async () => limits);
    local.reporterPlan = vi.fn(async () => plan);
    local.reporterInstall = vi.fn(async () => ({ installed: true, path: plan.path }));
    local.reporterRemove = vi.fn(async () => ({ installed: false, path: plan.path }));
    const { defined, run } = setup(local);
    for (const id of ["desk.agents.limits", "desk.agents.reporter"]) {
      expect(defined.get(id)?.agent?.readOnly).toBe(true);
      expect(defined.get(id)?.agent?.args).toMatchObject({ type: "object" });
    }
    for (const id of ["desk.agents.reporter-install", "desk.agents.reporter-remove"]) {
      expect(defined.get(id)).toBeDefined();
      expect(defined.get(id)?.agent).toBeUndefined();
    }
    expect(await run("desk.agents.limits", { agent: "codex" })).toEqual({ limits });
    expect(local.limits).toHaveBeenCalledWith({ agent: "codex" });
    expect(await run("desk.agents.reporter", { agent: "claude", account })).toEqual(plan);
    expect(local.reporterPlan).toHaveBeenCalledWith("claude", account);
    const yes = { agent: "claude", account, before: plan.before };
    expect(await run("desk.agents.reporter-install", yes, { caller: "desk" })).toEqual({
      installed: true,
      path: plan.path,
    });
    expect(local.reporterInstall).toHaveBeenCalledWith("claude", account, plan.before);
    expect(await run("desk.agents.reporter-remove", { agent: "claude", account })).toEqual({
      installed: false,
      path: plan.path,
    });
    await expect(run("desk.agents.limits", { account: "me" })).rejects.toThrow(/account/);
    await expect(run("desk.agents.reporter", { agent: "claude" })).rejects.toThrow(/account/);
    await expect(run("desk.agents.reporter-install", { agent: "claude", account })).rejects.toThrow(
      /before/,
    );
    expect(local.reporterInstall).toHaveBeenCalledTimes(1);

    // A run that ended on its program's limit carries it in its answer.
    const limited = {
      ...(await local.ask({ agent: "codex", prompt: "Review the open changes" })),
      state: "failed" as const,
      error: "You've hit your usage limit.",
      limit: { window: "primary", resetsAt: "2026-11-05T13:20:00Z" },
    };
    local.runs = vi.fn(async () => [limited]);
    const runs = (await run("desk.agents.runs", {})) as { runs: Array<Record<string, unknown>> };
    expect(runs.runs[0]?.limit).toEqual(limited.limit);
  });
});
