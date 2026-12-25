// @vitest-environment jsdom
// Settings › Hand gestures (ADR 0510): the switch, the hand, the sensitivity, and a menu per
// gesture that rebinds it at any time; a changed gesture has its own Reset.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { HANDS_BINDINGS, HANDS_ENABLED, HANDS_SENSITIVITY } from "../hands/bindings";
import { GESTURES } from "../hands/types";
import { Settings } from "../settings";
import { choicesFor, mountHandsSettings } from "./hands";
import { findSections } from "./panels";

const commands = {
  list: () => [
    { id: "desk.palette.open", title: "Search Desk" },
    { id: "desk.shell.desktop-next", title: "Next desktop" },
  ],
} as never;

const mount = (language: "en" | "ko" = "en") => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const pane = mountHandsSettings({ settings, commands, language });
  document.body.replaceChildren(pane.el);
  const q = <T extends Element>(key: string) => pane.el.querySelector<T>(`[data-key="${key}"]`);
  return { settings, pane, q };
};

describe("Settings › Hand gestures", () => {
  it("is off until turned on, and its switch turns it on", () => {
    const { settings, q } = mount();
    expect(settings.get(HANDS_ENABLED)).toBe(false);
    q<HTMLInputElement>("hands-enabled")?.click();
    expect(settings.get(HANDS_ENABLED)).toBe(true);
    expect(q<HTMLInputElement>("hands-enabled")?.checked).toBe(true);
  });

  it("lists every gesture with what it does now", () => {
    const { q } = mount();
    for (const g of GESTURES) expect(q(`hands-${g}`), g).not.toBeNull();
    const swipe = q<HTMLSelectElement>("hands-swipe-left");
    expect(swipe?.selectedOptions[0]?.textContent).toBe("desk.shell.desktop-previous");
    const pinch = q<HTMLSelectElement>("hands-pinch");
    expect(pinch?.selectedOptions[0]?.textContent).toBe("Click");
    expect(q<HTMLSelectElement>("hands-spread")?.selectedOptions[0]?.textContent).toBe("Nothing");
  });

  it("a menu rebinds its gesture, and Reset brings the default back", () => {
    const { settings, q } = mount();
    const menu = q<HTMLSelectElement>("hands-call") as HTMLSelectElement;
    const search = [...menu.options].find((o) => o.textContent === "Search Desk");
    menu.value = search?.value ?? "";
    menu.dispatchEvent(new Event("change"));
    expect(settings.get(HANDS_BINDINGS)).toEqual([
      { gesture: "call", action: "desk.palette.open" },
    ]);
    const reset = q<HTMLButtonElement>("hands-reset-call");
    expect(reset?.hidden).toBe(false);
    reset?.click();
    expect(settings.get(HANDS_BINDINGS)).toEqual([]);
    expect(q<HTMLButtonElement>("hands-reset-call")?.hidden).toBe(true);
  });

  it("offers lasting pointer acts only to gestures that last", () => {
    const actions = (g: Parameters<typeof choicesFor>[0]) =>
      choicesFor(g, commands, "en").map((c) => c.action);
    expect(actions("pinch-drag")).toContain("pointer.drag");
    expect(actions("pinch")).not.toContain("pointer.drag");
    expect(actions("pinch")).toContain("pointer.click");
  });

  it("sets the sensitivity by name, and speaks Korean", () => {
    const { settings, q } = mount("ko");
    const select = q<HTMLSelectElement>("hands-sensitivity") as HTMLSelectElement;
    select.value = "high";
    select.dispatchEvent(new Event("change"));
    expect(settings.get(HANDS_SENSITIVITY)).toBe(1.4);
    expect(q<HTMLSelectElement>("hands-pinch")?.getAttribute("aria-label")).toBe("집기");
  });

  it("is found by the window's search in both languages", () => {
    expect(findSections("gesture")).toContain("keyboard");
    expect(findSections("제스처")).toContain("keyboard");
  });
});
