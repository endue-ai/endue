/**
 * A long press (ADR 0711): the primary button held still on `el` for `LONG_PRESS_MS` runs `fire`,
 * and the click its release makes is swallowed, so a long press is never also a click. Moving past
 * the drag threshold, letting go or losing the pointer first leaves an ordinary press, and a drag
 * (`drag.ts`) on the same element works as before.
 */
import { listen } from "./dom";
import { DRAG_THRESHOLD } from "./drag";

/** How long the button is held before a press is a long one. */
export const LONG_PRESS_MS = 500;

export function longPress(el: HTMLElement, fire: () => void, ms = LONG_PRESS_MS): () => void {
  const win = el.ownerDocument.defaultView ?? window;
  let timer: number | undefined;
  let down: { x: number; y: number; id: number } | undefined;
  /** A long press fired: the click its release makes is not one. */
  let fired = false;
  const reset = () => {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
    down = undefined;
  };
  const offs = [
    listen(el, "pointerdown", (event) => {
      const e = event as PointerEvent;
      if (e.button !== 0 || !e.isPrimary) return;
      reset();
      fired = false;
      down = { x: e.clientX, y: e.clientY, id: e.pointerId };
      timer = win.setTimeout(() => {
        reset();
        fired = true;
        fire();
      }, ms);
    }),
    listen(win, "pointermove", (event) => {
      const e = event as PointerEvent;
      if (!down || e.pointerId !== down.id) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_THRESHOLD) reset();
    }),
    // Let go anywhere, even off `el`: the click, if any, follows in the same task; past it, a click
    // is a click again.
    listen(win, "pointerup", () => {
      reset();
      if (fired) win.setTimeout(() => (fired = false), 0);
    }),
    listen(win, "pointercancel", reset),
    listen(
      el,
      "click",
      (e) => {
        if (!fired) return;
        fired = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      { capture: true },
    ),
  ];
  return () => {
    reset();
    for (const off of offs) off();
  };
}
