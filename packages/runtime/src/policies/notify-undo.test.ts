// @vitest-environment jsdom
// An app's notice can carry one button that runs the app's own command (ADR 0470): the System app
// says what Eris changed, and its Undo puts the volume back. The core lets through only a command
// the app provides; the desk runs it, as the person, with the args the notice names.
import { afterEach, describe, expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { ManualClock } from "../clock";
import { PolicyHub } from "../hub";
import type { DeskContext } from "./context";
import { installNotify } from "./notify";

const RESTORE = "endue.system.restore";

afterEach(() => document.body.replaceChildren());

describe("a notice's own button", () => {
  it("shows the app's Undo and runs its command with the notice's args", async () => {
    const core = browserCore({ manifests: [] });
    const hub = new PolicyHub(core.client);
    const ctx = {
      hub,
      bridge: core.client,
      clock: new ManualClock(),
      mounted: () => false,
    } as unknown as DeskContext;
    const line = document.createElement("footer");
    document.body.replaceChildren(line);
    const policy = installNotify(ctx, line);
    const ran: unknown[] = [];
    hub.commands.define(RESTORE, {
      title: "Put the sound back",
      owner: "desk",
      run: (args) => void ran.push(args),
    });
    await hub.commands.settled();
    const args = { result: { before: { volume: 40 }, after: { volume: 30 } } };
    core.stub.emit({
      event: "ui.notified",
      data: {
        notificationId: "n1",
        caller: "endue.system",
        title: "Eris set the volume to 30",
        level: "success",
        action: { label: "Undo", command: RESTORE, args },
      },
    });
    expect(policy.notifications.current()?.actions).toEqual([
      { label: "Undo", command: RESTORE, args },
    ]);
    const undo = line.querySelector<HTMLButtonElement>(".desk-status-action");
    expect(undo?.textContent).toBe("Undo");
    undo?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await hub.commands.settled();
    expect(ran).toEqual([args]);
  });

  it("a notice without one has no button", async () => {
    const core = browserCore({ manifests: [] });
    const hub = new PolicyHub(core.client);
    const ctx = {
      hub,
      bridge: core.client,
      clock: new ManualClock(),
      mounted: () => false,
    } as unknown as DeskContext;
    const line = document.createElement("footer");
    const policy = installNotify(ctx, line);
    core.stub.emit({
      event: "ui.notified",
      data: { notificationId: "n2", caller: "endue.system", title: "Locked", level: "info" },
    });
    expect(policy.notifications.current()?.actions).toBeUndefined();
    expect(line.querySelector(".desk-status-action")).toBeNull();
  });
});
