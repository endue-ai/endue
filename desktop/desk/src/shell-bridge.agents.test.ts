import {
  type BridgeAdapter,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type LocalAgentAccount,
  type StubHandlers,
} from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { shellBridge } from "./shell-bridge";

const SCOPE = { permission: "agents:manage" };

function setup(handlers: StubHandlers = {}) {
  const stub = browserStub(handlers);
  const adapter: BridgeAdapter = {
    name: "test",
    call: (request, caller) => stub.call(request, caller),
    onEvent: (listener) => stub.onEvent(listener),
  };
  const calls = () => stub.calls.map(({ method, params }) => ({ method, params }));
  return { stub, bridge: shellBridge(new BridgeClient(adapter)), calls };
}

const ACCOUNT: LocalAgentAccount = {
  agent: "codex",
  id: "2222222222222222",
  label: "Work Codex",
  home: "/home/person/.codex",
  capability: { tokens: true, limits: true, account: false },
};

describe("the shell's local agents bridge", () => {
  test("usage and accounts are asked under agents:manage", async () => {
    const { bridge, calls, stub } = setup({
      "agents.accounts": () => ({ accounts: [ACCOUNT] }),
      "agents.accounts.label": () => ({ account: ACCOUNT }),
      "agents.usage": () => ({ rows: [], complete: false }),
    });
    const local = bridge.localAgents;
    if (!local?.accounts || !local.usage || !local.labelAccount) throw new Error("no usage calls");
    expect(await local.accounts()).toEqual([ACCOUNT]);
    const span = {
      from: "2026-11-03T00:00:00Z",
      to: "2026-11-05T00:00:00Z",
      groupBy: "day" as const,
    };
    expect(await local.usage({ ...span, agent: "codex" })).toEqual({ rows: [], complete: false });
    expect(await local.labelAccount("codex", ACCOUNT.id, "Work Codex")).toEqual(ACCOUNT);
    await local.labelAccount("codex", ACCOUNT.id);
    expect(calls()).toEqual([
      { method: "agents.accounts", params: { scope: SCOPE } },
      { method: "agents.usage", params: { ...span, agent: "codex", scope: SCOPE } },
      {
        method: "agents.accounts.label",
        params: { agent: "codex", account: ACCOUNT.id, label: "Work Codex", scope: SCOPE },
      },
      {
        method: "agents.accounts.label",
        params: { agent: "codex", account: ACCOUNT.id, scope: SCOPE },
      },
    ]);

    const heard: unknown[] = [];
    const off = local.onEvent((event) => heard.push(event));
    const moved: BridgeEvent = {
      event: "agents.usage.changed",
      data: { accounts: [{ agent: "codex", account: ACCOUNT.id }] },
    };
    stub.emit(moved);
    off();
    stub.emit(moved);
    expect(heard).toEqual([{ kind: "usage", accounts: [{ agent: "codex", account: ACCOUNT.id }] }]);
  });

  test("limits and the reporter are asked under agents:manage", async () => {
    const claude = "1111111111111111";
    const plan = { supported: true, installed: false, path: "/home/person/.claude/settings.json" };
    const { bridge, calls, stub } = setup({
      "agents.limits": () => ({ limits: [] }),
      "agents.reporter.plan": () => plan,
      "agents.reporter.install": () => ({ installed: true, path: plan.path }),
      "agents.reporter.remove": () => ({ installed: false, path: plan.path }),
    });
    const local = bridge.localAgents;
    if (!local?.limits || !local.reporterPlan || !local.reporterInstall || !local.reporterRemove)
      throw new Error("no limits calls");
    expect(await local.limits({ agent: "codex" })).toEqual([]);
    expect(await local.reporterPlan("claude", claude)).toEqual(plan);
    expect(await local.reporterInstall("claude", claude, "{}\n")).toEqual({
      installed: true,
      path: plan.path,
    });
    expect(await local.reporterRemove("claude", claude)).toEqual({
      installed: false,
      path: plan.path,
    });
    const named = { agent: "claude", account: claude, scope: SCOPE };
    expect(calls()).toEqual([
      { method: "agents.limits", params: { agent: "codex", scope: SCOPE } },
      { method: "agents.reporter.plan", params: named },
      { method: "agents.reporter.install", params: { ...named, before: "{}\n" } },
      { method: "agents.reporter.remove", params: named },
    ]);

    const heard: unknown[] = [];
    const off = local.onEvent((event) => heard.push(event));
    stub.emit({
      event: "agents.limits.changed",
      data: { accounts: [{ agent: "claude", account: claude }] },
    });
    off();
    expect(heard).toEqual([{ kind: "limits", accounts: [{ agent: "claude", account: claude }] }]);
  });
});
