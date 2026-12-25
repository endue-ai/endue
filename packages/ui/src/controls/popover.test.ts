// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { popover } from "./popover";

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const press = (target: HTMLElement, type: string) =>
  target.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
const pressEscape = (target: Element | null) => {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  return target?.dispatchEvent(event);
};

beforeEach(() => {
  document.body.innerHTML = `
    <button id="open">Columns</button>
    <div id="panel" class="desk-popover" aria-label="Columns"><input id="first" /><input id="second" /></div>
    <button id="after">After</button>`;
});

it("opens beside its button with the focus in it, and gives the focus back", () => {
  const opens = vi.fn();
  const layer = popover(byId("open"), byId("panel"), { opens });
  expect(byId("panel").hidden).toBe(true);
  expect(byId("panel").getAttribute("role")).toBe("dialog");
  expect(byId("open").getAttribute("aria-haspopup")).toBe("dialog");
  expect(byId("open").getAttribute("aria-controls")).toBe("panel");
  byId("open").click();
  expect(opens).toHaveBeenCalledOnce();
  expect(layer.isOpen).toBe(true);
  expect(byId("open").getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(byId("first"));
  expect(pressEscape(document.activeElement)).toBe(false);
  expect(byId("panel").hidden).toBe(true);
  expect(document.activeElement).toBe(byId("open"));
  // With nothing open, Escape is the window's.
  expect(pressEscape(document.activeElement)).toBe(true);
});

it("closes on its button again, on a press outside and when the focus goes elsewhere", () => {
  const closed = vi.fn();
  popover(byId("open"), byId("panel"), { closed, focus: () => byId("second") });
  byId("open").click();
  expect(document.activeElement).toBe(byId("second"));
  byId("open").click();
  expect(closed).toHaveBeenCalledTimes(1);

  byId("open").click();
  press(byId("first"), "pointerdown");
  expect(byId("panel").hidden).toBe(false);
  press(byId("after"), "pointerdown");
  expect(byId("panel").hidden).toBe(true);
  expect(closed).toHaveBeenCalledTimes(2);

  byId("open").click();
  byId("after").focus();
  expect(byId("panel").hidden).toBe(true);
  // The focus stays where the person put it.
  expect(document.activeElement).toBe(byId("after"));
});
