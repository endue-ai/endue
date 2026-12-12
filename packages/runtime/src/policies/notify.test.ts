import { BridgeClient, browserStub, stubCommands } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { PolicyHub } from "../hub";
import type { DeskContext } from "./context";
import { installNotify } from "./notify";

/** The status line as a plain object: text, a data-level and a class list; a notice with no actions reads nothing else. */
function statusLine(toggled: [string, boolean][] = []) {
  return {
    textContent: "",
    dataset: {} as DOMStringMap,
    classList: { toggle: (name: string, on: boolean) => toggled.push([name, on]) },
  } as unknown as HTMLElement;
}

function context(): DeskContext {
  const bridge = new BridgeClient(browserStub({}));
  return { hub: new PolicyHub(bridge), bridge, clock: new ManualClock() } as unknown as DeskContext;
}

describe("desk.notify's status line", () => {
  it("shows the base line again when a notice goes", () => {
    const line = statusLine();
    const policy = installNotify(context(), line);
    policy.setBase("endue did not start properly.");
    expect(line.textContent).toBe("endue did not start properly.");
    policy.notify({
      caller: "desk",
      title: "No profile nope — init.yaml names it.",
      level: "warning",
    });
    expect(line.textContent).toBe("No profile nope — init.yaml names it.");
    policy.notifications.dismiss();
    expect(line.textContent).toBe("endue did not start properly.");
  });

  it("offers Undo of the specific approved write receipt in a notice", async () => {
    const undone: string[] = [];
    const registry = stubCommands((event) => stub.emit(event));
    const stub = browserStub({
      ...registry.handlers,
      "perm.undoApproval": ({ approvalId }) => {
        undone.push(approvalId);
        return {};
      },
    });
    const bridge = new BridgeClient(stub);
    const hub = new PolicyHub(bridge);
    hub.settings.set("desk.notify.dnd", true);
    const ctx = { hub, bridge, clock: new ManualClock() } as unknown as DeskContext;
    const policy = installNotify(ctx, statusLine());
    await hub.commands.settled();
    stub.emit({ event: "perm.approval.done", data: { approvalId: "a-1", ok: true } });
    stub.emit({
      event: "perm.approval.done",
      data: { approvalId: "a-2", ok: true, undoable: true },
    });
    const notices = policy.notifications.history();
    expect(notices).toHaveLength(1);
    const [notice] = notices;
    if (!notice) throw new Error("Expected an undo notice");
    expect(notice.actions).toEqual([
      { label: "Undo", command: "desk.approvals.undo", args: { approvalId: "a-2" } },
    ]);
    await policy.activate(notice.id, true);
    expect(undone).toEqual(["a-2"]);
  });

  it.each([
    ["file-created", "~/Documents/new.txt", "File created"],
    ["file-saved", "~/Documents/new.txt", "File saved"],
    ["fact-remembered", undefined, "Fact remembered"],
    ["fact-edited", undefined, "Fact updated"],
    ["calendar-saved", undefined, "Calendar changed"],
    ["reminders-saved", undefined, "Reminders changed"],
  ] as const)("announces %s with the bound Undo", (change, path, title) => {
    const stub = browserStub({});
    const bridge = new BridgeClient(stub);
    const hub = new PolicyHub(bridge);
    hub.settings.set("desk.notify.dnd", true);
    const ctx = { hub, bridge, clock: new ManualClock() } as unknown as DeskContext;
    const policy = installNotify(ctx, statusLine());
    stub.emit({
      event: "perm.approval.done",
      data: { approvalId: "a-change", ok: true, undoable: true, change, ...(path ? { path } : {}) },
    });
    expect(policy.notifications.history()).toMatchObject([
      {
        title,
        ...(path ? { body: path } : {}),
        actions: [{ label: "Undo", args: { approvalId: "a-change" } }],
      },
    ]);
  });

  it("marks the line only while a notice has actions", () => {
    const toggled: [string, boolean][] = [];
    const policy = installNotify(context(), statusLine(toggled));
    policy.notify({ caller: "desk", title: "Plain notice", level: "info" });
    expect(toggled.at(-1)).toEqual(["has-actions", false]);
  });

  it("onPushed hears held notices too", () => {
    // Eris's feed takes what Usage, Traffic and Fleet tell, do-not-disturb or not (ADR 0625).
    const ctx = { ...context(), mounted: () => false } as unknown as DeskContext;
    const policy = installNotify(ctx, statusLine());
    const pushed: { title: string; held: boolean }[] = [];
    const shown: string[] = [];
    const stop = policy.onPushed?.((n) => pushed.push({ title: n.title, held: n.held }));
    policy.onShown((n) => shown.push(n.title));
    policy.notify({
      caller: "desk.fleet",
      title: "Mira waits for your approval",
      level: "warning",
    });
    ctx.hub.settings.set("desk.notify.dnd", true);
    policy.notify({ caller: "endue.usage", title: "Claude is at 95%", level: "warning" });
    expect(pushed).toEqual([
      { title: "Mira waits for your approval", held: false },
      { title: "Claude is at 95%", held: true },
    ]);
    expect(shown).toEqual(["Mira waits for your approval"]);
    stop?.();
    policy.notify({ caller: "desk", title: "After", level: "info" });
    expect(pushed).toHaveLength(2);
  });
});
