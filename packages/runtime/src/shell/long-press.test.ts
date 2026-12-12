// @vitest-environment jsdom
// A long press (ADR 0711): held still for LONG_PRESS_MS it fires once and its click is not a click;
// a short press, a press that moves, or another button is an ordinary press.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAG_THRESHOLD } from "./drag";
import { LONG_PRESS_MS, longPress } from "./long-press";

function pointer(target: EventTarget, type: string, x = 10, button = 0) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      isPrimary: true,
      button,
      clientX: x,
      clientY: 20,
    }),
  );
}

describe("a long press", () => {
  let el: HTMLButtonElement;
  let fire: ReturnType<typeof vi.fn<() => void>>;
  let clicked: ReturnType<typeof vi.fn<() => void>>;
  let dispose: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    el = document.createElement("button");
    document.body.append(el);
    fire = vi.fn<() => void>();
    clicked = vi.fn<() => void>();
    dispose = longPress(el, fire);
    el.addEventListener("click", clicked);
  });
  afterEach(() => {
    dispose();
    el.remove();
    vi.useRealTimers();
  });

  /** Press, hold for `ms`, let go: the click a release makes follows in the same task. */
  const press = (ms: number) => {
    pointer(el, "pointerdown");
    vi.advanceTimersByTime(ms);
    pointer(el, "pointerup");
    el.click();
  };

  it("fires once, held still, and the click its release makes is swallowed", () => {
    press(LONG_PRESS_MS + 50);
    expect(fire).toHaveBeenCalledOnce();
    expect(clicked).not.toHaveBeenCalled();
    // The next press is a click again.
    vi.advanceTimersByTime(1);
    press(100);
    expect(fire).toHaveBeenCalledOnce();
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("a short press is a click and fires nothing", () => {
    press(LONG_PRESS_MS - 100);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(fire).not.toHaveBeenCalled();
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("moving past the drag threshold makes it an ordinary press", () => {
    pointer(el, "pointerdown", 10);
    pointer(window, "pointermove", 10 + DRAG_THRESHOLD + 1);
    vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    expect(fire).not.toHaveBeenCalled();
  });

  it("let go off the element, a later click is still a click", () => {
    pointer(el, "pointerdown");
    vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    pointer(document.body, "pointerup");
    vi.advanceTimersByTime(1);
    el.click();
    expect(fire).toHaveBeenCalledOnce();
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("another button does not start one", () => {
    pointer(el, "pointerdown", 10, 2);
    vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    expect(fire).not.toHaveBeenCalled();
  });

  it("disposed, a press held still fires nothing", () => {
    dispose();
    pointer(el, "pointerdown");
    vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    expect(fire).not.toHaveBeenCalled();
  });
});
