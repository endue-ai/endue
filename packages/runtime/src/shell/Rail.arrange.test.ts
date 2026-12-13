// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "./rail-fixtures";
import { type DeskState, type Store, sampleState } from "./state";

describe("the Arrange button (ADR 0220)", () => {
  let root: HTMLDivElement;
  let store: Store;
  let dispose: () => void;
  let run: ReturnType<typeof vi.fn>;

  const window_ = (id: string, more: Record<string, unknown> = {}) => ({
    id,
    app: "endue.shell",
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    pinned: false,
    ...more,
  });
  const button = () => root.querySelector<HTMLButtonElement>('[data-rail="arrange"]');
  const actions = () => root.querySelector<HTMLElement>('[data-popover="arrange"]');
  const action = (key: string) =>
    actions()?.querySelector<HTMLButtonElement>(`[data-arrange="${key}"]`);
  const over = (el: Element | null) => {
    el?.dispatchEvent(new Event("pointerover", { bubbles: true }));
    el?.dispatchEvent(new Event("pointermove", { bubbles: true }));
  };
  const off = (el: Element | null) => el?.dispatchEvent(new Event("pointerleave"));

  beforeEach(() => {
    vi.useFakeTimers();
    const state = sampleState("en", 0);
    const rig = mount({
      state: { ...state, wm: { ...state.wm, windows: { "1": [window_("notes")] } } } as DeskState,
    });
    ({ root, store, dispose, run } = rig);
  });

  afterEach(() => {
    dispose();
    root.remove();
    vi.useRealTimers();
  });

  it("is the rail's last button and shows its actions once the pointer is on it", () => {
    const all = [...root.querySelectorAll<HTMLElement>(".rail-button")].map((b) => b.dataset.rail);
    expect(all.at(-1)).toBe("arrange");
    expect(actions()).toBeNull();
    over(button());
    expect(store.get().popover).toBe("arrange");
    expect(
      [...(actions()?.querySelectorAll("[data-arrange]") ?? [])].map((b) => b.textContent),
    ).toEqual([
      "Tile windows⌥⌘G",
      "Cascade windows",
      "Spread windows out",
      "Restore previous layout",
    ]);
    expect(action("tile")?.getAttribute("aria-keyshortcuts")).toBe("Meta+Alt+G");
    expect(actions()?.querySelector("[role=separator]")?.nextElementSibling).toBe(
      action("restore"),
    );
  });

  it("puts them away once the pointer has left the button and the actions, not before", () => {
    over(button());
    off(root.querySelector(".rail"));
    vi.advanceTimersByTime(300);
    expect(actions()).not.toBeNull();
    // Onto the actions in time: they stay for as long as the pointer is on them.
    actions()?.parentElement?.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(2000);
    expect(actions()).not.toBeNull();
    actions()?.parentElement?.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(349);
    expect(actions()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(actions()).toBeNull();
    expect(store.get().popover).toBeNull();
  });

  it("keeps them open after a press, until the next press", () => {
    over(button());
    button()?.click();
    off(root.querySelector(".rail"));
    vi.advanceTimersByTime(2000);
    expect(actions()).not.toBeNull();
    button()?.click();
    expect(actions()).toBeNull();
    // With no pointer on it (the keyboard, a touch): a press opens them, and they stay.
    button()?.click();
    vi.advanceTimersByTime(2000);
    expect(actions()).not.toBeNull();
  });

  it("stays closed under a stationary pointer when a press redraws the Arrange button", () => {
    over(button());
    button()?.click();
    off(root.querySelector(".rail"));
    vi.advanceTimersByTime(500);
    over(button());
    const pressed = button();
    pressed?.click();
    expect(button()).not.toBe(pressed);
    // Chromium can hit-test the rail itself before it hits the replacement button.
    root.querySelector(".rail")?.dispatchEvent(new Event("pointerover", { bubbles: true }));
    over(button());
    expect(actions()).toBeNull();
    over(root.querySelector('[data-rail="clock"]'));
    over(button());
    expect(actions()).not.toBeNull();
  });

  it("opens over no other card of the rail", () => {
    store.set({ popover: "clock" });
    over(button());
    expect(store.get().popover).toBe("clock");
  });

  it("runs an action's command and closes; one that cannot run does nothing", () => {
    over(button());
    expect(action("restore")?.getAttribute("aria-disabled")).toBe("true");
    action("restore")?.click();
    expect(run).not.toHaveBeenCalledWith("desk.windows.restore-arrangement");
    expect(actions()).not.toBeNull();
    expect(action("tile")?.getAttribute("aria-disabled")).toBe("false");
    action("tile")?.click();
    expect(run).toHaveBeenCalledWith("desk.windows.tile");
    expect(actions()).toBeNull();
  });

  it("offers Restore once the window manager has an arrangement to put back", () => {
    over(button());
    store.set({ wm: { ...store.get().wm, restorable: true } });
    expect(action("restore")?.getAttribute("aria-disabled")).toBe("false");
    action("restore")?.click();
    expect(run).toHaveBeenCalledWith("desk.windows.restore-arrangement");
  });
});
