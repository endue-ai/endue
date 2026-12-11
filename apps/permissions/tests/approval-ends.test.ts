// The card of a restart, shut-down or log-out an agent asks for names what it would end (ADR 0470):
// the buffers with unsaved changes and the agent runs still going, read from desk.buffers.list and
// desk.runs.list once the card shows; no other card reads them.
import { describe, expect, it } from "vitest";
import type { PermApprovalData } from "../../../packages/bridge/src/index";
import { appInfo, type Handlers, type Mounted, mount } from "./harness";

const BUFFERS = [
  { id: "file:~/Notes/plan.md", name: "plan.md", app: "endue.notes", modified: true },
  { id: "file:~/a.csv", name: "a.csv", app: "endue.sheets", modified: false },
];
const RUNS = { runs: [{ id: "r1", title: "Fix the tests", state: "running" }] };

/** A desk whose two lists answer `buffers` and `runs` (cmd.answered right after cmd.invoke). */
function desk(answers: Record<string, unknown>) {
  let next = 0;
  let mounted: Mounted | undefined;
  const handlers: Handlers = {
    "app.list": () => ({ apps: [appInfo("endue.system", "System", "ui")] }),
    "events.subscribe": () => ({ subscriptionId: "sub-1" }),
    "perm.list": () => ({ grants: [] }),
    "cmd.invoke": (params: { id: string }) => {
      const invocationId = `i-${++next}`;
      setTimeout(() =>
        mounted?.host.emit({
          event: "cmd.answered",
          data: {
            invocationId,
            id: params.id,
            caller: "endue.permissions",
            ok: true,
            result: answers[params.id],
          },
        }),
      );
      return { invocationId };
    },
  } as Handlers;
  return {
    async show(data: PermApprovalData) {
      mounted = await mount(handlers);
      mounted.host.emit({ event: "perm.approval", data });
      await mounted.settle();
      await new Promise((resolve) => setTimeout(resolve, 5));
      await mounted.settle();
      return mounted;
    },
  };
}

const restart: PermApprovalData = {
  approvalId: "a-1",
  caller: "agent:eris",
  action: "cmd.invoke",
  permission: { permission: "cmd:invoke", ids: ["endue.system.restart"] },
  target: "endue.system.restart",
  preview: { kind: "args", text: "{}" },
};

describe("what a restart would end", () => {
  it("names the unsaved buffers and the running agent runs", async () => {
    const { view, params } = await desk({
      "desk.buffers.list": BUFFERS,
      "desk.runs.list": RUNS,
    }).show(restart);
    const lines = view.approvals.at(-1)?.preview?.lines.map((l: { text: string }) => l.text);
    expect(lines).toEqual([
      "{}",
      "Unsaved changes would be lost in: plan.md",
      "These agent runs would stop: Fix the tests",
    ]);
    expect(params("cmd.invoke").map((p) => (p as { id: string }).id)).toEqual([
      "desk.buffers.list",
      "desk.runs.list",
    ]);
  });

  it("says when nothing would be lost, for system.act's acts too", async () => {
    const logOut: PermApprovalData = {
      ...restart,
      action: "system.act",
      permission: { permission: "system:control", groups: ["session"] },
      target: "log-out",
      preview: undefined,
    };
    const { view } = await desk({ "desk.buffers.list": [], "desk.runs.list": { runs: [] } }).show(
      logOut,
    );
    expect(view.approvals.at(-1)?.title).toBe("Agent eris wants to act on the computer itself");
    expect(view.approvals.at(-1)?.preview?.lines.map((l: { text: string }) => l.text)).toEqual([
      "Nothing is unsaved, and no agent run would stop.",
    ]);
  });

  it("reads nothing for any other card", async () => {
    const lock = { ...restart, action: "system.act" as const, target: "lock" };
    const { params, view } = await desk({}).show(lock);
    expect(params("cmd.invoke")).toEqual([]);
    expect(view.approvals.at(-1)?.preview?.lines.map((l: { text: string }) => l.text)).toEqual([
      "{}",
    ]);
  });
});
