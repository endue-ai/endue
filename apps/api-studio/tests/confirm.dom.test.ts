// @vitest-environment jsdom
// What takes something away is pressed on purpose (C-02, DV-02): a danger dialog starts on Cancel
// and Enter never presses its danger button; Close others and Close all ask about unsaved tabs.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createActions } from "../ui/actions.js";
import { createApp } from "../ui/app.js";
import { confirm, dialog } from "../ui/menu.js";
import { newRequest } from "../ui/model.js";
import { say, speak } from "./words";

speak();
afterEach(() => document.body.replaceChildren());

const enter = (target: Element) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>(".as-dialog-foot button")];

describe("a confirmation", () => {
  it("that takes something away starts on Cancel, and Enter there presses nothing else", async () => {
    const answer = confirm("Delete", "Move Echo to the trash?", "Delete", true);
    const [cancel, del] = buttons();
    expect(cancel?.textContent).toBe(say("dialog.cancel"));
    expect(del?.textContent).toContain("Delete");
    expect(document.activeElement).toBe(cancel);
    enter(cancel as Element);
    // Enter on the focused Cancel is the button's own; the danger button was not pressed.
    expect(document.querySelector(".as-dialog")).not.toBeNull();
    cancel?.click();
    await expect(answer).resolves.toBe(false);
  });

  it("that takes nothing away starts on its action, and Enter in a field presses it", async () => {
    const input = document.createElement("input");
    const answer = dialog({
      title: "Rename",
      body: input,
      actions: [
        { label: "Cancel", value: () => undefined },
        { label: "Rename", kind: "desk-btn-primary", value: () => "renamed" },
      ],
    });
    expect(document.activeElement).toBe(input);
    enter(input);
    await expect(answer).resolves.toBe("renamed");
  });

  it("with a field and a danger action never presses it on Enter", async () => {
    const input = document.createElement("input");
    const answer = dialog({
      title: "Delete everything",
      body: input,
      actions: [
        { label: "Cancel", value: () => false },
        { label: "Delete", kind: "desk-btn-danger", value: () => true },
      ],
    });
    enter(input);
    expect(document.querySelector(".as-dialog")).not.toBeNull();
    buttons()[0]?.click();
    await expect(answer).resolves.toBe(false);
  });
});

describe("Close others and Close all", () => {
  function studio() {
    const app = createApp();
    const S = { app } as unknown as Record<string, unknown> & { app: ReturnType<typeof createApp> };
    Object.assign(S, createActions(S as never));
    const ref = (path: string) => ({ collection: "c", path });
    const a = app.open(newRequest({ name: "A", url: "https://a" }), ref("a"));
    const b = app.open(newRequest({ name: "B", url: "https://b" }), ref("b"));
    const c = app.open(newRequest({ name: "C", url: "https://c" }), ref("c"));
    return { S: S as never as ReturnType<typeof createActions> & typeof S, app, a, b, c };
  }

  it("ask about each unsaved tab; Cancel closes nothing", async () => {
    const { S, app, a, b, c } = studio();
    b.req.name = "B, changed";
    c.req.name = "C, changed";
    const asked: string[] = [];
    S.askUnsaved = vi.fn(async (tab) => {
      asked.push(tab.req.name);
      return tab === b ? "discard" : undefined;
    });
    await S.closeTabs(a);
    expect(asked).toEqual(["B, changed", "C, changed"]);
    expect(app.state.tabs).toHaveLength(3);
  });

  it("ask about a tab opened and changed while a question was open", async () => {
    const { S, app, a, b } = studio();
    b.req.name = "B, changed";
    const asked: string[] = [];
    S.askUnsaved = vi.fn(async (tab) => {
      asked.push(tab.req.name);
      if (tab === b) {
        // Meanwhile a request opens in a new tab and is changed.
        const d = app.open(newRequest({ name: "D", url: "https://d" }), {
          collection: "c",
          path: "d",
        });
        d.req.name = "D, changed";
        return "discard";
      }
      return undefined;
    });
    await S.closeTabs(a);
    expect(asked).toEqual(["B, changed", "D, changed"]);
    // Cancel on the new tab closes nothing.
    expect(app.state.tabs.map((t) => t.req.name)).toContain("D, changed");
  });

  it("close everything when the kept tab was closed meanwhile", async () => {
    const { S, app, a, b } = studio();
    b.req.name = "B, changed";
    S.askUnsaved = vi.fn(async () => {
      app.close(a.id);
      return "discard";
    });
    await S.closeTabs(a);
    expect(app.state.tabs).toEqual([]);
  });

  it("save or discard each, then close every tab but the one kept", async () => {
    const { S, app, a, b, c } = studio();
    b.req.name = "B, changed";
    const save = vi.fn(async () => true);
    S.save = save;
    S.askUnsaved = vi.fn(async () => "save");
    await S.closeTabs(a);
    expect(save).toHaveBeenCalledExactlyOnceWith(b);
    expect(app.state.tabs.map((t) => t.id)).toEqual([a.id]);
    // Close all, with nothing unsaved, asks nothing.
    await S.closeTabs();
    expect(app.state.tabs).toEqual([]);
    expect(S.askUnsaved).toHaveBeenCalledOnce();
    expect(c).toBeDefined();
  });
});
