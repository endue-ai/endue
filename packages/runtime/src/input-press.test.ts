// @vitest-environment jsdom
// Enter and Space press the control with the focus; a binding of them runs only where the focus is
// on no control, the desk itself (ADR 0771). Fields keep their keys as before.
import { afterEach, describe, expect, it } from "vitest";
import { listenForShortcuts, ShortcutRouter } from "./input";

const offs: Array<() => void> = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

function rig() {
  const router = new ShortcutRouter({ platform: "mac" });
  const ran: string[] = [];
  offs.push(router.bind("Enter", () => void ran.push("Enter")));
  offs.push(router.bind("Space", () => void ran.push("Space")));
  offs.push(router.bind("Alt+Enter", () => void ran.push("Alt+Enter")));
  offs.push(listenForShortcuts(window, router));
  const press = (target: Element, key: string, more: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { ran, press };
}

describe("Enter and Space on the desk (ADR 0771)", () => {
  it("run their binding where the focus is on no control", () => {
    const { ran, press } = rig();
    expect(press(document.body, "Enter")).toBe(true);
    expect(press(document.body, " ")).toBe(true);
    const pane = document.body.appendChild(document.createElement("div"));
    expect(press(pane, "Enter")).toBe(true);
    expect(ran).toEqual(["Enter", "Space", "Enter"]);
  });

  it("stay the control's on a button, a link, a row of a menu or anything in the tab order", () => {
    const { ran, press } = rig();
    const button = document.body.appendChild(document.createElement("button"));
    const icon = button.appendChild(document.createElement("span"));
    const link = document.body.appendChild(
      Object.assign(document.createElement("a"), { href: "#x" }),
    );
    const item = document.body.appendChild(document.createElement("div"));
    item.setAttribute("role", "menuitem");
    const tile = document.body.appendChild(document.createElement("div"));
    tile.tabIndex = 0;
    for (const target of [button, icon, link, item, tile]) {
      expect(press(target, "Enter")).toBe(false);
      expect(press(target, " ")).toBe(false);
    }
    expect(ran).toEqual([]);
  });

  it("stay the control's inside a component's shadow root, and a field there keeps its keys", () => {
    const { ran, press } = rig();
    const host = document.body.appendChild(document.createElement("desk-agent-session"));
    const root = host.attachShadow({ mode: "open" });
    const group = root.appendChild(document.createElement("button"));
    const field = root.appendChild(document.createElement("input"));
    const composed = (target: Element, key: string) => {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(composed(group, "Enter")).toBe(false);
    expect(composed(group, " ")).toBe(false);
    expect(composed(field, "Enter")).toBe(false);
    // The component itself, with the focus on no control inside it, is the desk's.
    expect(press(host, "Enter")).toBe(true);
    expect(ran).toEqual(["Enter"]);
  });

  it("leaves a chord with a modifier to the desk on a control, and a field its own keys", () => {
    const { ran, press } = rig();
    const button = document.body.appendChild(document.createElement("button"));
    expect(press(button, "Enter", { altKey: true })).toBe(true);
    const field = document.body.appendChild(document.createElement("input"));
    expect(press(field, "Enter")).toBe(false);
    expect(ran).toEqual(["Alt+Enter"]);
  });

  it("is the focus's own once something before the desk took the key", () => {
    const { ran } = rig();
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    document.body.addEventListener("keydown", (e) => e.preventDefault(), { once: true });
    document.body.dispatchEvent(event);
    expect(ran).toEqual([]);
  });
});
