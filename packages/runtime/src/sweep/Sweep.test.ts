// @vitest-environment jsdom
// A plain drag on the empty desk (ADR 0565): it draws the sweep's area and selects the windows and
// the agents' floating profiles it touches, whatever Cmd+drag's mode is; Shift keeps panning;
// Escape or a click on the empty desk lets the selection go, and what leaves the desktop in front
// or is put away leaves it.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SurfacePlacement } from "../modes/types";
import { desktopId } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { heldWindows } from "../wm/host";
import { mountSweep } from "./Sweep";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

const rect = (x: number, y: number, w: number, h: number) =>
  ({ x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h }) as DOMRect;

const placed = (id: string, x: number, y: number): SurfacePlacement => ({
  id,
  app: `endue.${id}`,
  x,
  y,
  w: 300,
  h: 200,
  pinned: false,
});

/** A desk of two windows and two floating profiles, the sweep mounted on its root. */
function setup() {
  const root = document.createElement("div");
  root.className = "shell";
  root.getBoundingClientRect = () => rect(0, 0, 1440, 900);
  root.setPointerCapture = () => undefined;
  root.releasePointerCapture = () => undefined;
  document.body.append(root);
  const windows = [placed("one", 100, 100), placed("two", 800, 100)];
  for (const p of windows) {
    const section = document.createElement("section");
    section.className = "surface";
    section.dataset.surface = p.id;
    root.append(section);
  }
  for (const [view, x, y] of [
    ["local:claude", 120, 500],
    ["agent:mira", 900, 600],
  ] as const) {
    const el = document.createElement("div");
    el.className = "agent-float";
    el.dataset.view = view;
    el.getBoundingClientRect = () => rect(x, y, 96, 76);
    root.append(el);
  }
  const store = new Store(emptyState("en"));
  store.set((s) => ({
    floats: [{ view: "local:claude" }, { view: "agent:mira" }],
    wm: {
      ...s.wm,
      here: desktopId(s),
      windows: { [desktopId(s)]: windows },
      front: windows.map((p, z) => ({ id: p.id, rect: { x: p.x, y: p.y, w: p.w, h: p.h }, z })),
    },
  }));
  const run = vi.fn(async () => undefined);
  const ctx = {
    store,
    platform: "mac",
    held: heldWindows(),
    wm: { grab: vi.fn() },
    runtime: { notify: vi.fn(), commands: { run } },
    bridge: {},
  } as unknown as ShellCtx;
  cleanups.push(mountSweep(root, ctx));
  return { root, store, ctx, run };
}

type Keys = { shiftKey?: boolean; metaKey?: boolean };
const pointer = (type: string, x: number, y: number, keys: Keys) =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
    ...keys,
  });

/** Drag on `root` from `a` to `b`, holding `keys`. */
function sweep(root: HTMLElement, a: [number, number], b: [number, number], keys: Keys = {}) {
  root.dispatchEvent(pointer("pointerdown", a[0], a[1], keys));
  window.dispatchEvent(pointer("pointermove", (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, keys));
  window.dispatchEvent(pointer("pointermove", b[0], b[1], keys));
  window.dispatchEvent(pointer("pointerup", b[0], b[1], keys));
}

const picked = (store: Store) => {
  const { selected, floats } = store.get().sweep;
  return { selected, floats };
};
const tick = () => new Promise((r) => setTimeout(r, 0));
const bar = (root: HTMLElement) =>
  root.querySelector(".sweep-bar")?.textContent?.replace(/\s+/g, " ") ?? "";

describe("the sweep bar's language", () => {
  it("is the desk's, and follows a change of it while the bar is up", async () => {
    const { root, store, ctx, run } = setup();
    store.set({ lang: "ko" });
    sweep(root, [50, 50], [500, 560]);
    await tick();
    const words = () => [
      root.querySelector(".sweep-bar")?.getAttribute("aria-label"),
      root.querySelector(".sweep-count")?.textContent,
      ...[...root.querySelectorAll(".sweep-bar .btn")].map((b) => b.textContent),
      root.querySelector(".sweep-bar > :last-child")?.getAttribute("aria-label"),
    ];
    expect(words()).toEqual([
      "영역 선택",
      "2개 선택",
      "정리",
      "스냅샷",
      "Eris에게 묻기",
      "서랍에 넣기",
      "닫기",
      "선택 해제",
    ]);
    store.set({ lang: "fr" });
    await tick();
    expect(words()[1]).toBe("Sélection\u00a0: 2");
    expect(run).not.toHaveBeenCalled();
    expect(ctx.runtime.notify).not.toHaveBeenCalled();
  });
});

describe("a plain drag on the empty desk", () => {
  it("selects the windows and the profiles it touches, whatever Cmd+drag's mode", async () => {
    const { root, store } = setup();
    store.set((s) => ({ sweep: { ...s.sweep, mode: "arrange" } }));
    sweep(root, [50, 50], [500, 560]);
    await tick();
    expect(picked(store)).toEqual({ selected: ["one"], floats: ["local:claude"] });
    expect(root.querySelectorAll(".sweep-ring")).toHaveLength(1);
    expect(bar(root)).toContain("2 selected");
    const tools = [...root.querySelectorAll(".sweep-bar .btn")].map((b) => b.textContent);
    expect(tools).toEqual(["Arrange", "Snapshot", "Ask Eris", "Put away", "Close"]);
    // Another plain drag replaces it.
    sweep(root, [700, 50], [1300, 700]);
    await tick();
    expect(picked(store)).toEqual({ selected: ["two"], floats: ["agent:mira"] });
  });

  it("selects nothing with Shift, which pans", async () => {
    const { root, store } = setup();
    sweep(root, [50, 50], [500, 560], { shiftKey: true });
    await tick();
    expect(picked(store)).toEqual({ selected: [], floats: [] });
  });

  it("lets the selection go on Escape or a click on the empty desk", async () => {
    const { root, store } = setup();
    sweep(root, [50, 50], [1300, 700]);
    await tick();
    expect(picked(store).selected).toEqual(["one", "two"]);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(picked(store)).toEqual({ selected: [], floats: [] });
    sweep(root, [50, 50], [1300, 700]);
    await tick();
    root.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(picked(store)).toEqual({ selected: [], floats: [] });
  });

  it("loses a window that leaves the desktop in front and a profile put away", async () => {
    const { root, store } = setup();
    sweep(root, [50, 50], [1300, 700]);
    await tick();
    store.set((s) => ({ wm: { ...s.wm, front: s.wm.front.filter((w) => w.id === "one") } }));
    store.set({ floats: [{ view: "agent:mira" }] });
    expect(picked(store)).toEqual({ selected: ["one"], floats: ["agent:mira"] });
  });

  it("offers only what profiles take while no window is selected, and puts them away", async () => {
    const { root, store, run } = setup();
    sweep(root, [50, 450], [1300, 700]);
    await tick();
    expect(picked(store)).toEqual({ selected: [], floats: ["local:claude", "agent:mira"] });
    expect(bar(root)).toContain("2 selected");
    const tools = () => [...root.querySelectorAll<HTMLButtonElement>(".sweep-bar .btn")];
    expect(tools().map((b) => b.textContent)).toEqual(["Put away"]);
    tools()[0]?.click();
    await tick();
    expect(run).not.toHaveBeenCalled();
    expect(store.get().floats).toEqual([]);
    expect(picked(store)).toEqual({ selected: [], floats: [] });
  });

  it("starts nowhere a window is, though the page hears a press there on its background", async () => {
    // In the app a window lies in a page of its own (ADR 0201): the desk's page has nothing where it
    // is drawn, and hears a press on it as one on its root. This is a drag by window one's title.
    const { root, store } = setup();
    const area = () => document.querySelector<HTMLElement>(".sweep-area:not([hidden])");
    root.dispatchEvent(pointer("pointerdown", 150, 110, {}));
    window.dispatchEvent(pointer("pointermove", 400, 300, {}));
    window.dispatchEvent(pointer("pointermove", 600, 400, {}));
    expect(area()).toBeNull();
    window.dispatchEvent(pointer("pointerup", 600, 400, {}));
    await tick();
    expect(picked(store)).toEqual({ selected: [], floats: [] });
    // Nor does a click on a window let a selection go.
    sweep(root, [50, 50], [1300, 700]);
    await tick();
    root.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 150, clientY: 110 }));
    expect(picked(store).selected).toEqual(["one", "two"]);
  });

  it("starts on no window, even one whose page the desk cannot find", async () => {
    // A window is the window manager's wherever it is drawn, open page or not.
    const { root, store } = setup();
    root.querySelector('[data-surface="one"]')?.remove();
    const area = () => document.querySelector<HTMLElement>(".sweep-area:not([hidden])");
    root.dispatchEvent(pointer("pointerdown", 150, 110, {}));
    window.dispatchEvent(pointer("pointermove", 400, 300, {}));
    expect(area()).toBeNull();
    window.dispatchEvent(pointer("pointerup", 400, 300, {}));
    await tick();
    expect(picked(store)).toEqual({ selected: [], floats: [] });
  });

  it("stops at once when the window manager takes the press for a window", async () => {
    // Whatever the page missed: once a window is held (moved or resized), no area is drawn.
    const { root, store, ctx } = setup();
    const area = () => document.querySelector<HTMLElement>(".sweep-area:not([hidden])");
    root.dispatchEvent(pointer("pointerdown", 50, 50, {}));
    window.dispatchEvent(pointer("pointermove", 200, 300, {}));
    expect(area()).not.toBeNull();
    ctx.held?.hold("one", { x: 150, y: 250, w: 300, h: 200 });
    expect(area()).toBeNull();
    window.dispatchEvent(pointer("pointermove", 500, 560, {}));
    expect(area()).toBeNull();
    window.dispatchEvent(pointer("pointerup", 500, 560, {}));
    await tick();
    expect(picked(store)).toEqual({ selected: [], floats: [] });
  });

  it("takes the focus off a bar's button pressed last, so Enter on the desk is the talk line's (#1682)", () => {
    // The sweep cancels the press's default (no native selection), which would have done this.
    const { root } = setup();
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    const press = root.dispatchEvent(pointer("pointerdown", 50, 50, {}));
    window.dispatchEvent(pointer("pointerup", 50, 50, {}));
    expect(press).toBe(false);
    expect(document.activeElement).not.toBe(button);
  });

  it("leaves a field its focus, and a press on a window leaves the focus where it is (#1682)", () => {
    const { root } = setup();
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    root.dispatchEvent(pointer("pointerdown", 50, 50, {}));
    window.dispatchEvent(pointer("pointerup", 50, 50, {}));
    expect(document.activeElement).toBe(field);
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    // Window one is drawn at 100,100: the press is its page's, not the sweep's.
    root.dispatchEvent(pointer("pointerdown", 150, 110, {}));
    window.dispatchEvent(pointer("pointerup", 150, 110, {}));
    expect(document.activeElement).toBe(button);
  });

  it("keeps Cmd+drag's modes: Cmd + Shift adds in Select", async () => {
    const { root, store } = setup();
    sweep(root, [50, 50], [500, 400], { metaKey: true });
    await tick();
    expect(picked(store)).toEqual({ selected: ["one"], floats: [] });
    sweep(root, [700, 50], [1300, 700], { metaKey: true, shiftKey: true });
    await tick();
    expect(picked(store)).toEqual({ selected: ["one", "two"], floats: ["agent:mira"] });
  });
});
