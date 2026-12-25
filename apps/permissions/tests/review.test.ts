// endue.permissions.review (ADR 0542): a review shows an approval's own card with every other
// waiting approval of its command and scope under it; the list is allowed at once, or one opened.
import { describe, expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import type { PermApprovalData } from "../../../packages/bridge/src/index";
import { createPermissions } from "../ui/controller.js";
import { wireReview } from "../ui/review.js";
import { appInfo, MANAGE, recordingView } from "./harness";
import { catalogs } from "./say";

const push = (approvalId: string, scope = "endue.git.push"): PermApprovalData => ({
  approvalId,
  caller: "agent:mira",
  action: "cmd.invoke",
  permission: { permission: "cmd:invoke", ids: [scope] },
  target: scope,
  preview: { kind: "args", text: `{"remote":"origin","run":"${approvalId}"}` },
});

async function mounted() {
  const host = createTestHost({
    appId: "endue.permissions",
    messages: { folder: "messages", catalogs },
    handlers: {
      "app.list": () => ({ apps: [appInfo("example.notes", "Notes", "ui")] }),
      "events.subscribe": () => ({ subscriptionId: "sub-1" }),
      "perm.list": () => ({ grants: [] }),
      "perm.approve": () => ({}),
    },
  });
  const view = recordingView();
  let app: ReturnType<typeof createPermissions> | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        app = createPermissions(ctx, view);
        wireReview(ctx, (id, alone) => app?.review(id, alone) ?? false);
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
  if (!app) throw new Error("the app did not mount");
  const params = (method: string) =>
    host.calls.filter((c) => c.method === method).map((c) => c.params);
  return { host, view, app, settle, params };
}

describe("endue.permissions.review", () => {
  it("reviews approvals of one command and scope together", async () => {
    const { host, view, app, settle, params } = await mounted();
    // Three of one command and scope, one of another, and the first of them in front on arrival.
    for (const data of [push("a-1", "endue.git.fetch"), push("a-2"), push("a-3"), push("a-4")])
      host.emit({ event: "perm.approval", data });
    await settle();
    expect(view.approvals.at(-1)).toMatchObject({ approvalId: "a-1", same: [] });

    expect(await host.invoke("endue.permissions.review", { approval: "a-3" })).toEqual({
      shown: true,
    });
    await settle();
    const card = view.approvals.at(-1);
    expect(card?.approvalId).toBe("a-3");
    // The card lists the other two of its kind, and not the one of another scope.
    expect(card?.same.map((item) => item.approvalId)).toEqual(["a-2", "a-4"]);
    expect(card?.same[0]).toMatchObject({ who: "Agent mira" });
    // Reviewing approves nothing by itself.
    expect(params("perm.approve")).toEqual([]);

    // Opening one shows its own card, alone.
    app.review("a-4", true);
    await settle();
    expect(view.approvals.at(-1)).toMatchObject({ approvalId: "a-4", same: [] });

    // Back to the list: allowing it answers each of the three as its Allow would (once: these
    // offer nothing longer), and a-1 waits on.
    await host.invoke("endue.permissions.review", { approval: "a-2" });
    await settle();
    expect(view.approvals.at(-1)?.same.map((item) => item.approvalId)).toEqual(["a-4", "a-3"]);
    await app.answer("list");
    await settle();
    expect(params("perm.approve")).toEqual([
      { approvalId: "a-2", answer: "once", scope: MANAGE },
      { approvalId: "a-4", answer: "once", scope: MANAGE },
      { approvalId: "a-3", answer: "once", scope: MANAGE },
    ]);
    expect(view.approvals.at(-1)).toMatchObject({ approvalId: "a-1", same: [] });
    expect(view.statuses.at(-1)).toContain("Allowed 3 calls of Agent mira.");

    // An approval that no longer waits, or an agent asking, is refused.
    await expect(host.invoke("endue.permissions.review", { approval: "a-3" })).rejects.toThrow(
      /no longer waits/,
    );
  });
});
