// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ShellCtx } from "./context";
import { mountPan, wheelPan } from "./Pan";
import { Store, sampleState } from "./state";

describe("the wheel's pan", () => {
  it("sends the wheel's own step, in pixels, lines of 16 or pages", () => {
    const sent: unknown[] = [];
    const ctx = {
      wm: {
        edit: (edits: unknown[]) => {
          sent.push(...edits);
          return Promise.resolve([]);
        },
      },
    } as unknown as ShellCtx;
    const wheel = (init: WheelEventInit) => new WheelEvent("wheel", init);
    // Never a pan worked out from the store's: two wheels before a publish are two steps.
    wheelPan(ctx, wheel({ deltaX: 5, deltaY: -3 }), 800);
    wheelPan(ctx, wheel({ deltaX: 5, deltaY: -3 }), 800);
    wheelPan(ctx, wheel({ deltaX: 1, deltaY: 2, deltaMode: 1 }), 800);
    wheelPan(ctx, wheel({ deltaX: 1, deltaY: 1, deltaMode: 2 }), 800);
    expect(sent).toEqual([
      { op: "pan-by", by: { x: -5, y: 3 } },
      { op: "pan-by", by: { x: -5, y: 3 } },
      { op: "pan-by", by: { x: -16, y: -32 } },
      { op: "pan-by", by: { x: -800, y: -800 } },
    ]);
  });
});

describe("the canvas hint", () => {
  let root: HTMLDivElement;
  let control: HTMLButtonElement;
  let dispose: () => void;

  beforeEach(() => {
    root = document.createElement("div");
    control = document.createElement("button");
    root.append(control);
    document.body.append(root);
    const ctx = {
      store: new Store(sampleState("en", 0)),
      tr: (key: string) => key,
    } as unknown as ShellCtx;
    dispose = mountPan(root, ctx);
  });

  afterEach(() => {
    dispose();
    root.remove();
  });

  const over = (target: Element) =>
    target.dispatchEvent(new Event("pointerover", { bubbles: true }));
  /** The pointer moved onto `target`, as the browser says it: over first, then the move. */
  const onto = (target: Element) => {
    over(target);
    target.dispatchEvent(new Event("pointermove", { bubbles: true }));
  };

  it("is the empty canvas's alone, never a control's tooltip", () => {
    expect(root.hasAttribute("title")).toBe(false);
    onto(root);
    expect(root.title).toBe("panHint");
    onto(control);
    expect(control.closest("[title]")).toBeNull();
  });

  it("waits for the pointer to move: the engine puts one over the canvas as the page opens", () => {
    over(root);
    expect(root.hasAttribute("title")).toBe(false);
    onto(control);
    onto(root);
    expect(root.title).toBe("panHint");
    // Onto a window, whose frame keeps the moves to itself.
    over(control);
    expect(root.hasAttribute("title")).toBe(false);
  });

  it("the_hint_shows_once_a_session", () => {
    onto(root);
    expect(root.title).toBe("panHint");
    onto(control);
    // Back over the canvas between windows: it no longer covers the window next to the pointer.
    onto(root);
    expect(root.hasAttribute("title")).toBe(false);
  });
});

describe("the canvas hint after a pan", () => {
  it("it_never_shows_after_a_pan", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const ctx = {
      store: new Store(sampleState("en", 0)),
      tr: (key: string) => key,
      wm: { edit: () => Promise.resolve([]) },
    } as unknown as ShellCtx;
    const dispose = mountPan(root, ctx);
    root.dispatchEvent(new WheelEvent("wheel", { deltaY: 10, bubbles: true, cancelable: true }));
    root.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(root.hasAttribute("title")).toBe(false);
    dispose();
    root.remove();
  });
});

describe("the pan", () => {
  it("the pan mounts no button of its own", () => {
    // The way back to the origin is the strip's under the canvas map (MapStrip.ts, issue 296).
    const root = document.createElement("div");
    document.body.append(root);
    const store = new Store({ ...sampleState("en", 0), pan: { "1": { x: -300, y: -200 } } });
    const dispose = mountPan(root, { store, tr: (key: string) => key } as unknown as ShellCtx);
    expect(root.classList.contains("has-canvas")).toBe(true);
    expect(root.style.getPropertyValue("--pan-x")).toBe("-300px");
    expect(root.querySelector(".canvas-reset")).toBeNull();
    expect(root.querySelector("button")).toBeNull();
    dispose();
    root.remove();
  });
});
