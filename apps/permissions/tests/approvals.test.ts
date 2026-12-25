import { describe, expect, it } from "vitest";
import type { PermApprovalData } from "../../../packages/bridge/src/index";
import { appInfo, type Handlers, MANAGE, type Mounted, mount } from "./harness";

function core(extra: Handlers = {}): Handlers {
  return {
    "app.list": () => ({ apps: [appInfo("example.notes", "Notes", "ui")] }),
    "events.subscribe": () => ({ subscriptionId: "sub-1" }),
    "perm.list": () => ({ grants: [] }),
    "perm.approve": () => ({}),
    ...extra,
  };
}

const DIFF =
  "--- ~/Notes/a.md\n+++ ~/Notes/a.md\n@@ -1,2 +1,2 @@\n # Today\n-Buy milk\n+Buy oat milk\n";

const write = (approvalId: string, extra: Partial<PermApprovalData> = {}): PermApprovalData => ({
  approvalId,
  caller: "agent:mira",
  action: "fs.write",
  permission: { permission: "fs:write", paths: ["~/Notes/**"] },
  target: "~/Notes/a.md",
  preview: { kind: "diff", text: DIFF },
  size: 21,
  task: "t3",
  ...extra,
});

const spawn: PermApprovalData = {
  approvalId: "a-9",
  caller: "agent:theo",
  action: "proc.spawn",
  permission: { permission: "proc:spawn", commands: ["git"] },
  target: "git",
  preview: { kind: "command", text: "git push --force origin main" },
};

async function held(handlers: Handlers, ...approvals: PermApprovalData[]): Promise<Mounted> {
  const mounted = await mount(handlers);
  for (const data of approvals) mounted.host.emit({ event: "perm.approval", data });
  await mounted.settle();
  return mounted;
}

describe("the approval card (ADR 0078)", () => {
  it("names the agent, the action, the path, the size and the diff", async () => {
    const { host, view } = await held(core(), write("a-1"));
    expect(host.visible).toBe(true);
    expect(view.approvals.at(-1)).toMatchObject({
      kind: "approval",
      approvalId: "a-1",
      title: "Agent mira wants to write a file",
      caller: { id: "agent:mira", name: "Agent mira", kind: "Agent" },
      action: "Write a file",
      target: "~/Notes/a.md",
      size: "21 bytes",
      lasts: "Allow also covers its other writes in ~/Notes/** until the conversation ends.",
      waiting: 0,
    });
    expect(view.approvals.at(-1)).toHaveProperty("preview", {
      kind: "diff",
      truncated: false,
      lines: [
        { text: "--- ~/Notes/a.md", change: "file" },
        { text: "+++ ~/Notes/a.md", change: "file" },
        { text: "@@ -1,2 +1,2 @@", change: "hunk" },
        { text: " # Today", change: "same" },
        { text: "-Buy milk", change: "removed" },
        { text: "+Buy oat milk", change: "added" },
      ],
    });
  });

  it("asks before Eris remembers a fact, with the fact as its preview (ADR 0096)", async () => {
    const fact: PermApprovalData = {
      approvalId: "a-7",
      caller: "agent:eris",
      action: "memory.remember",
      permission: { permission: "memory:write" },
      target: "Prefers pnpm over npm",
      preview: { kind: "fact", text: "Prefers pnpm over npm" },
      task: "t3",
    };
    const { view } = await held(core(), fact);
    expect(view.approvals.at(-1)).toMatchObject({
      kind: "approval",
      approvalId: "a-7",
      action: "Remember",
      target: "Prefers pnpm over npm",
      lasts: "Allow also covers the other facts it keeps until the conversation ends.",
    });
    expect(view.approvals.at(-1)?.title).toMatch(/wants to remember this$/);
    expect(view.approvals.at(-1)).toHaveProperty("preview", {
      kind: "fact",
      truncated: false,
      lines: [{ text: "Prefers pnpm over npm", change: "same" }],
    });
  });

  it("Allow answers the longest the core offers: always, else this conversation, else once (ADR 0941)", async () => {
    const { task: _none, ...bare } = write("a-3");
    const always = write("a-1", { always: { permission: "fs:write", paths: ["~/Notes/**"] } });
    const mounted = await held(core(), always, write("a-2"), bare, write("a-4"));
    const { app, host, view, params, settle } = mounted;
    for (const choice of ["allow", "allow", "allow", "deny"] as const) {
      await app.answer(choice);
      await settle();
    }
    expect(params("perm.approve")).toEqual([
      { approvalId: "a-1", answer: "always", scope: MANAGE },
      { approvalId: "a-2", answer: "task", scope: MANAGE },
      { approvalId: "a-3", answer: "once", scope: MANAGE },
      { approvalId: "a-4", answer: "deny", scope: MANAGE },
    ]);
    for (const said of [
      "Always allowed Agent mira: Write a file ~/Notes/a.md. It is in the list of grants.",
      "Allowed Agent mira for this conversation: Write a file ~/Notes/a.md.",
      "Allowed Agent mira once: Write a file ~/Notes/a.md.",
    ])
      expect(view.statuses).toContainEqual(expect.stringContaining(said));
    expect(view.statuses.at(-1)).toBe("Denied Agent mira: Write a file ~/Notes/a.md.");
    expect(view.approvals.at(-1)).toBeNull();
    expect(host.visible).toBe(false);
  });

  it("Allow of a shell, an interpreter or a program that starts another never lasts (ADR 0941)", async () => {
    const run = (approvalId: string, command: string, task?: string): PermApprovalData => ({
      ...spawn,
      approvalId,
      permission: { permission: "proc:spawn", commands: [command] },
      target: command,
      always: { permission: "proc:spawn", commands: [command] },
      ...(task ? { task } : {}),
    });
    const mounted = await held(
      core(),
      run("a-1", "bash", "t3"),
      run("a-2", "/usr/bin/python3.12"),
      run("a-3", "C:\\Windows\\System32\\cmd.exe", "t3"),
      run("a-4", "env"),
      run("a-5", "git", "t3"),
    );
    expect(mounted.view.approvals.at(-1)?.lasts).toBe(
      "Allow also covers running bash again until the conversation ends.",
    );
    for (let i = 0; i < 5; i++) {
      await mounted.app.answer("allow");
      await mounted.settle();
    }
    expect(mounted.params("perm.approve").map((p) => (p as { answer: string }).answer)).toEqual([
      "task",
      "once",
      "task",
      "once",
      "always",
    ]);
  });

  it("says a call asked every time is allowed only this once; a narrower answer it lacks does nothing, and Escape denies", async () => {
    const { task: _none, ...bare } = write("a-1");
    const { app, view, params, settle } = await held(core(), bare);
    expect(view.approvals.at(-1)).toMatchObject({
      approvalId: "a-1",
      lasts: "This is asked every time: Allow covers this call only.",
    });
    await app.answer("task");
    await settle();
    expect(params("perm.approve")).toEqual([]);
    expect(app.key("Escape")).toBe(true);
    await settle();
    expect(params("perm.approve")).toEqual([{ approvalId: "a-1", answer: "deny", scope: MANAGE }]);
  });

  it("answers until I stop only when the core supplies the app name; Allow never picks it", async () => {
    const safari: PermApprovalData = {
      approvalId: "a-safari",
      caller: "agent:eris",
      action: "computer.input.click",
      permission: { permission: "computer:control" },
      target: "Safari (com.apple.Safari)",
      untilStopApp: "Safari",
    };
    const { app, view, params, settle } = await held(core(), write("a-file"), safari);
    await app.answer("app");
    expect(params("perm.approve")).toEqual([]);
    await app.answer("deny");
    await settle();
    expect(view.approvals.at(-1)).toMatchObject({
      approvalId: "a-safari",
      lasts: "This is asked every time: Allow covers this call only.",
    });
    await app.answer("app");
    expect(params("perm.approve").at(-1)).toEqual({
      approvalId: "a-safari",
      answer: "app",
      scope: MANAGE,
    });
  });

  it("Allow lasts only when the core names what it keeps (ADR 0464, ADR 0941)", async () => {
    const terminal: PermApprovalData = {
      approvalId: "a-run",
      caller: "agent:eris",
      action: "cmd.invoke",
      permission: { permission: "cmd:invoke", ids: ["endue.terminal.run"] },
      target: "git",
      task: "t1",
      always: { permission: "proc:spawn", commands: ["git"] },
    };
    const { app, view, params, settle } = await held(core(), write("a-file"), terminal);
    expect(view.approvals.at(-1)?.lasts).toMatch(/^Allow also covers/);
    await app.answer("always");
    expect(params("perm.approve")).toEqual([]);
    await app.answer("deny");
    await settle();
    expect(view.approvals.at(-1)).toMatchObject({
      lasts: expect.stringMatching(/^Allow lasts: .*Run programs: git/),
    });
    await app.answer("allow");
    await settle();
    expect(params("perm.approve").at(-1)).toEqual({
      approvalId: "a-run",
      answer: "always",
      scope: MANAGE,
    });
    expect(view.statuses.at(-1)).toBe(
      "Always allowed Agent eris: Run a command git. It is in the list of grants.",
    );
  });

  it("shows a spawn's command line", async () => {
    const { view } = await held(core(), spawn);
    expect(view.approvals.at(-1)).toMatchObject({
      title: "Agent theo wants to run a program",
      action: "Run a program",
      target: "git",
      size: "",
      lasts: "This is asked every time: Allow covers this call only.",
      preview: {
        kind: "command",
        truncated: false,
        lines: [{ text: "git push --force origin main", change: "same" }],
      },
    });
  });

  it("moves directly to the next card when a write is approved", async () => {
    const mounted = await held(core(), write("a-1"), spawn);
    await mounted.app.answer("once");
    await mounted.settle();
    expect(mounted.view.approvals.at(-1)).toMatchObject({ kind: "approval", approvalId: "a-9" });
    mounted.host.emit({
      event: "perm.approval.done",
      data: {
        approvalId: "a-1",
        ok: true,
        bytesWritten: 21,
        undoable: true,
      },
    });
    await mounted.settle();
    expect(mounted.view.approvals.at(-1)).toMatchObject({ kind: "approval", approvalId: "a-9" });
    expect(mounted.params("cmd.undo")).toEqual([]);
  });

  it("dismisses the last approval without requiring a second confirmation", async () => {
    const mounted = await held(core(), write("a-1"));
    await mounted.app.answer("once");
    await mounted.settle();
    expect(mounted.view.approvals.at(-1)).toBeNull();
    expect(mounted.host.visible).toBe(false);
  });

  it("queues approvals with prompts, one card at a time", async () => {
    const mounted = await held(core(), write("a-1"));
    mounted.host.emit({
      event: "perm.prompt",
      data: {
        promptId: "p1",
        caller: "example.notes",
        permission: { permission: "fs:read", paths: ["~/Notes/**"] },
        duration: "session",
      },
    });
    await mounted.settle();
    expect(mounted.view.approvals.at(-1)).toMatchObject({ approvalId: "a-1", waiting: 1 });
    await mounted.app.answer("deny");
    await mounted.settle();
    expect(mounted.view.approvals.at(-1)).toBeNull();
    expect(mounted.view.prompts.at(-1)).toMatchObject({ promptId: "p1", waiting: 0 });
  });
});
