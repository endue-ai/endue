// A question asked while the page was not listening yet (the desk starting, the page loading or
// waking) had its perm.prompt already: the page asks the core for what waits (perm.pending) as it
// starts. Before, that question never showed, and whoever asked it waited for ever.
import { describe, expect, it } from "vitest";
import type { PermApprovalData, PermPromptData } from "../../../packages/bridge/src/index";
import { appInfo, type Handlers, MANAGE, mount } from "./harness";

const ask = (promptId: string): PermPromptData => ({
  promptId,
  caller: "example.notes",
  permission: { permission: "fs:read", paths: ["~/Notes/**"] },
  duration: "session",
});

const write: PermApprovalData = {
  approvalId: "a-1",
  caller: "agent:mira",
  action: "fs.write",
  permission: { permission: "fs:write", paths: ["~/Notes/**"] },
  target: "~/Notes/a.md",
};

const core = (prompts: PermPromptData[], approvals: PermApprovalData[] = []): Handlers => ({
  "app.list": () => ({ apps: [appInfo("example.notes", "Notes", "ui")] }),
  "events.subscribe": () => ({ subscriptionId: "sub-1" }),
  "perm.list": () => ({ grants: [] }),
  "perm.answer": () => ({}),
  "perm.pending": () => ({ prompts, approvals }),
});

describe("what waited before the page listened", () => {
  it("shows the questions in the order they were asked, and answers each", async () => {
    const { app, host, params, settle, view } = await mount(core([ask("p-1"), ask("p-2")]));
    expect(params("perm.pending")).toEqual([{ scope: MANAGE }]);
    expect(host.visible).toBe(true);
    expect(view.prompts.at(-1)).toMatchObject({ promptId: "p-1", waiting: 1 });
    await app.answer("always");
    await app.answer("refuse");
    await settle();
    expect(params("perm.answer")).toMatchObject([
      { promptId: "p-1", granted: true },
      { promptId: "p-2", granted: false },
    ]);
    expect(host.visible).toBe(false);
  });

  it("asks a question once when its event comes as well", async () => {
    const { app, host, settle, view } = await mount(core([ask("p-1")]));
    host.emit({ event: "perm.prompt", data: ask("p-1") });
    await settle();
    expect(view.prompts.at(-1)).toMatchObject({ promptId: "p-1", waiting: 0 });
    await app.answer("always");
    host.emit({ event: "perm.prompt", data: ask("p-1") });
    await settle();
    expect(host.visible).toBe(false);
  });

  it("shows an agent's approval after the questions", async () => {
    const { host, settle, view } = await mount(core([ask("p-1")], [write]));
    expect(view.prompts.at(-1)).toMatchObject({ promptId: "p-1", waiting: 1 });
    host.emit({ event: "perm.settled", data: { kind: "prompt", id: "p-1" } });
    await settle();
    expect(view.approvals.at(-1)).toMatchObject({ approvalId: "a-1", waiting: 0 });
  });

  it("drops a card it kept across a reload that nobody waits on any more", async () => {
    const cards = [ask("p-1"), ask("p-2")].map((data) => ({ kind: "prompt", data }));
    const { view } = await mount(core([ask("p-2")]), { cards });
    expect(view.prompts.at(-1)).toMatchObject({ promptId: "p-2", waiting: 0 });
  });

  it("keeps the cards it kept, and stays quiet, when the core cannot say what waits", async () => {
    const handlers = core([]);
    delete handlers["perm.pending"];
    const kept = await mount(handlers, { cards: [{ kind: "prompt", data: ask("p-1") }] });
    expect(kept.view.prompts.at(-1)).toMatchObject({ promptId: "p-1" });
    const none = await mount(handlers);
    expect(none.host.visible).not.toBe(true);
    expect(none.view.statuses).toEqual([]);
  });
});
