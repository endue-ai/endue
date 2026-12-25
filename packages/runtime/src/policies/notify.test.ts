// @vitest-environment jsdom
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
    // Eris's feed takes what Usage and Traffic tell, do-not-disturb or not (ADR 0625).
    const ctx = { ...context(), mounted: () => false } as unknown as DeskContext;
    const policy = installNotify(ctx, statusLine());
    const pushed: { title: string; held: boolean }[] = [];
    const shown: string[] = [];
    const stop = policy.onPushed?.((n) => pushed.push({ title: n.title, held: n.held }));
    policy.onShown((n) => shown.push(n.title));
    policy.notify({
      caller: "endue.traffic",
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

describe("a notice's picture (ADR 0958)", () => {
  // A real status line in a page, the centre's control after it as the runtime places it.
  function page() {
    const doc = document.implementation.createHTMLDocument("desk");
    const line = doc.createElement("footer");
    doc.body.append(line);
    return { doc, line, policy: installNotify(context(), line) };
  }
  const PICTURE = {
    src: "data:image/png;base64,iVBORw0KGgo=",
    width: 480,
    height: 560,
    alt: "The first screen of Weather",
  };
  const pictures = (doc: Document) => [...doc.querySelectorAll("figure.desk-status-picture")];

  it("shows under the line, beside it, while its notice shows, and goes when it does", () => {
    const { doc, line, policy } = page();
    policy.notify({ caller: "desk", title: "Plain", level: "info" });
    expect(pictures(doc)).toEqual([]);
    policy.notify({
      caller: "desk",
      title: "Weather is ready to install",
      level: "success",
      actions: [{ label: "Install", command: "desk.eris.app.build.install" }],
      picture: PICTURE,
    });
    const [figure] = pictures(doc) as HTMLElement[];
    expect(figure?.previousElementSibling).toBe(line);
    expect(figure?.hidden).toBe(false);
    const image = figure?.querySelector("img");
    expect(image?.getAttribute("src")).toBe(PICTURE.src);
    expect(image?.alt).toBe(PICTURE.alt);
    expect([image?.width, image?.height]).toEqual([480, 560]);
    expect(line.querySelector("img")).toBeNull();
    policy.notifications.dismiss();
    expect(figure?.hidden).toBe(true);
    expect(figure?.querySelector("img")).toBeNull();
    // A later one with a picture uses the same place.
    policy.notify({ caller: "desk", title: "Again", level: "info", picture: PICTURE });
    expect(pictures(doc)).toHaveLength(1);
    expect(figure?.hidden).toBe(false);
    policy.dispose();
    expect(pictures(doc)).toEqual([]);
  });

  it("is dropped when it is not a picture of a size with words", () => {
    const { doc, policy } = page();
    for (const picture of [
      { ...PICTURE, src: "https://example.com/a.png" },
      { ...PICTURE, src: "data:image/svg+xml;base64,PHN2Zz4=" },
      { ...PICTURE, alt: " " },
      { ...PICTURE, width: 0 },
      { ...PICTURE, height: Number.NaN },
    ]) {
      const notice = policy.notify({ caller: "desk", title: "Odd", level: "info", picture });
      expect(notice.picture).toBeUndefined();
    }
    expect(pictures(doc)).toEqual([]);
  });
});
