// While Eris asks (ADR 0621) an agent's approval is her question, answered in words: the app raises
// no card for it, Fleet's Review has her ask it again, and a caller's permission request keeps its
// card. The `approval-cards` setting brings the approval cards back.
import { describe, expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import type { PermApprovalData, PermPromptData } from "../../../packages/bridge/src/index";
import { ASK_NOW, createAsked } from "../ui/asked.js";
import { appInfo, recordingView } from "./harness";
import { catalogs } from "./say";

const push = (approvalId: string): PermApprovalData => ({
  approvalId,
  caller: "agent:mira",
  action: "cmd.invoke",
  permission: { permission: "cmd:invoke", ids: ["endue.git.push"] },
  target: "endue.git.push",
  preview: { kind: "args", text: '{"remote":"origin"}' },
});

const request: PermPromptData = {
  promptId: "p1",
  caller: "example.notes",
  permission: { permission: "fs:read", paths: ["~/Notes/**"] },
  reason: "To index your notes",
  duration: "session",
};

async function mounted(settings: Record<string, unknown> = {}) {
  const asked: unknown[] = [];
  const host = createTestHost({
    appId: "endue.permissions",
    messages: { folder: "messages", catalogs },
    settings,
    grants: [{ permission: "cmd:invoke", ids: [ASK_NOW] }],
    commands: {
      [ASK_NOW]: (args) => {
        asked.push(args);
        return { asked: true };
      },
    },
    handlers: {
      "app.list": () => ({ apps: [appInfo("example.notes", "Notes", "ui")] }),
      "events.subscribe": () => ({ subscriptionId: "sub-1" }),
      "perm.list": () => ({ grants: [] }),
      "perm.approve": () => ({}),
      "perm.answer": () => ({}),
    },
  });
  const view = recordingView();
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        const app = await createAsked(ctx, view);
        await app.ready;
      },
    },
    host.transport,
  );
  await host.call(
    "cmd.register",
    { id: "endue.permissions.review", title: "review" },
    "endue.permissions",
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) await host.settle();
  };
  await settle();
  return { host, view, asked, settle };
}

describe("approvals while Eris asks", () => {
  it("raises no card for an agent's approval; a permission request keeps its card", async () => {
    const { host, view, settle } = await mounted();
    host.emit({ event: "perm.approval", data: push("a-1") });
    await settle();
    expect(view.approvals.filter(Boolean)).toEqual([]);
    expect(host.visible).not.toBe(true);

    host.emit({ event: "perm.prompt", data: request });
    await settle();
    expect(view.prompts.at(-1)).toMatchObject({ promptId: "p1" });
    expect(host.visible).toBe(true);
  });

  it("Fleet's Review has Eris ask the approval again", async () => {
    const { host, view, asked, settle } = await mounted();
    host.emit({ event: "perm.approval", data: push("a-1") });
    await settle();
    expect(await host.invoke("endue.permissions.review", { approval: "a-1" })).toEqual({
      shown: true,
    });
    await settle();
    expect(asked).toEqual([{ approval: "a-1" }]);
    expect(view.approvals.filter(Boolean)).toEqual([]);
  });

  it("with approval cards on, the card shows as before", async () => {
    const { host, view, asked, settle } = await mounted({ "approval-cards": true });
    host.emit({ event: "perm.approval", data: push("a-1") });
    await settle();
    expect(view.approvals.at(-1)).toMatchObject({ approvalId: "a-1" });
    await host.invoke("endue.permissions.review", { approval: "a-1" });
    await settle();
    expect(asked).toEqual([]);
  });
});
