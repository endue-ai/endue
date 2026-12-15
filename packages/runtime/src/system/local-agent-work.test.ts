// Work that continues a session (CX-02, #1487): desk.agents.work waits for the person and hands the
// program agent access in its session; every ask an agent made is named to the core by its
// invocation, so the run is that agent's (ADR 0665).
import { describe, expect, it, vi } from "vitest";
import { localAgentsStub } from "../bridge/local-agents";
import type { CommandCaller, CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { defineLocalAgentCommands } from "./local-agent-commands";

const CLAUDE = "5b1c2d3e-0000-4000-8000-000000000001";
const CODEX = "019a7f00-0000-4000-8000-000000000001";
const ERIS: CommandCaller = { caller: "agent:eris", invocationId: "i-7" };

function setup() {
  const local = localAgentsStub({ epoch: 0, stepMs: 0 });
  const defined = new Map<string, CommandSpec>();
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
  };
  const ctx = {
    store: new Store(emptyState("en")),
    bridge: { localAgents: local },
    runtime: { commands },
    wall: () => 0,
  } as unknown as ShellCtx;
  defineLocalAgentCommands(ctx, { waitMs: 1000 });
  const run = (id: string, args: unknown, from: CommandCaller = ERIS) => {
    const spec = defined.get(id);
    if (!spec) throw new Error(`no ${id}`);
    // As the registry runs it: a check that throws is a refused call.
    return Promise.resolve().then(() => spec.run(args, from));
  };
  return { defined, local, run, ask: vi.spyOn(local, "ask") };
}

describe("desk.agents.work", () => {
  it("is offered to agents as irreversible work that runs a program", () => {
    const { defined } = setup();
    const spec = defined.get("desk.agents.work");
    expect(spec?.agent).toMatchObject({ irreversible: true, risk: "runs" });
    expect(spec?.agent?.readOnly).toBeUndefined();
    expect(spec?.agent?.args).toMatchObject({ required: ["agent", "prompt", "sessionId"] });
  });

  it("continues the session with agent access, named as the agent's invocation", async () => {
    const { run, ask } = setup();
    const done = (await run("desk.agents.work", {
      agent: "claude",
      prompt: "Finish grouping the notices",
      sessionId: CLAUDE,
    })) as { state: string; sessionId: string };
    expect(ask).toHaveBeenLastCalledWith({
      agent: "claude",
      prompt: "Finish grouping the notices",
      sessionId: CLAUDE,
      access: "agent",
      invocationId: "i-7",
    });
    expect(done).toMatchObject({ state: "done", sessionId: CLAUDE });
  });

  it("forks a Codex session, and refuses work with no session, a folder or a Claude fork", async () => {
    const { run, ask } = setup();
    await run("desk.agents.work", {
      agent: "codex",
      prompt: "Try it",
      sessionId: CODEX,
      fork: true,
    });
    expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ fork: true, access: "agent" }));
    await expect(run("desk.agents.work", { agent: "claude", prompt: "Go" })).rejects.toThrow(
      /sessionId/,
    );
    const folder = { agent: "claude", prompt: "Go", sessionId: CLAUDE, folder: "~/work" };
    await expect(run("desk.agents.work", folder)).rejects.toThrow(/folder/);
    const fork = { agent: "claude", prompt: "Go", sessionId: CLAUDE, fork: true };
    await expect(run("desk.agents.work", fork)).rejects.toThrow(/fork/);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe("an agent's ask, named to the core", () => {
  it("names the invocation read-only, and forks a Codex session", async () => {
    const { run, ask } = setup();
    await run("desk.agents.ask", { agent: "codex", prompt: "Look", sessionId: CODEX, fork: true });
    expect(ask).toHaveBeenLastCalledWith({
      agent: "codex",
      prompt: "Look",
      sessionId: CODEX,
      fork: true,
      access: "read-only",
      invocationId: "i-7",
    });
    await expect(
      run("desk.agents.ask", { agent: "codex", prompt: "Look", fork: true }),
    ).rejects.toThrow(/fork/);
  });

  it("names none for the person's own ask", async () => {
    const { run, ask } = setup();
    await run("desk.agents.ask", { agent: "claude", prompt: "Look", folder: "~/work" }, {});
    expect(ask.mock.lastCall?.[0]).not.toHaveProperty("invocationId");
  });
});
