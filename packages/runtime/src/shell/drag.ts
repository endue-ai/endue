/** Pointer capture starts at once so crossing an app frame cannot lose the drag. */
export const DRAG_THRESHOLD = 8;

export interface DragHandlers {
  /** Return false to ignore this pointer (a button inside the handle, say). */
  accept?(event: PointerEvent): boolean;
  cursor?:
    | "grabbing"
    | "col-resize"
    | "row-resize"
    | "nwse-resize"
    | "nesw-resize"
    | "ns-resize"
    | "ew-resize";
  /** The press was accepted: a host that runs the drag itself hears of it here (ADR 0153). */
  press?(down: PointerEvent): void;
  /** The drag begins: the pointer has moved past the threshold from `down`, where it was pressed. */
  start?(down: PointerEvent): void;
  move(dx: number, dy: number, event: PointerEvent): void;
  /** `event` is the pointer's last place, for snapping on a successful drop. */
  end(dx: number, dy: number, event: PointerEvent): void;
  /** Restore the preview without saving when interrupted, including during disposal. */
  cancel?(): void;
}

export function draggable(handle: HTMLElement, handlers: DragHandlers): () => void {
  let cancel: (() => void) | undefined;
  let clearClick: (() => void) | undefined;
  const down = (e: PointerEvent) => {
    if (cancel || e.button !== 0 || !e.isPrimary || handlers.accept?.(e) === false) return;
    // The handle's document now: a window's moves into a page of its own once placed (ADR 0201).
    const doc = handle.ownerDocument;
    const win = doc.defaultView ?? window;
    const root = doc.documentElement;
    // Native selection begins on press, before the movement threshold. Cancelling only pointermove
    // is too late, especially when focusing the window redraws the title under the pointer.
    e.preventDefault();
    clearClick?.();
    handlers.press?.(e);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let dragging = false;
    const previousCursor = root.style.getPropertyValue("--desk-drag-cursor");
    const previousPriority = root.style.getPropertyPriority("--desk-drag-cursor");
    try {
      handle.setPointerCapture?.(e.pointerId);
    } catch {
      // The browser may already have stopped tracking this pointer.
    }
    const cleanup = () => {
      cancel = undefined;
      win.removeEventListener("pointermove", move);
      win.removeEventListener("pointerup", up);
      win.removeEventListener("pointercancel", interrupted);
      win.removeEventListener("blur", abort);
      win.removeEventListener("keydown", key, true);
      handle.removeEventListener("lostpointercapture", interrupted);
      if (dragging) {
        root.classList.remove("is-grabbing");
        if (previousCursor)
          root.style.setProperty("--desk-drag-cursor", previousCursor, previousPriority);
        else root.style.removeProperty("--desk-drag-cursor");
      }
      try {
        handle.releasePointerCapture?.(e.pointerId);
      } catch {
        // A cancelled or removed handle may have lost capture already.
      }
    };
    const abort = () => {
      cleanup();
      if (dragging) handlers.cancel?.();
    };
    const interrupted = (event: PointerEvent) => {
      if (event.pointerId === e.pointerId) abort();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      abort();
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const dx = m.clientX - x0;
      const dy = m.clientY - y0;
      if (!dragging && Math.hypot(dx, dy) <= DRAG_THRESHOLD) return;
      if (!dragging) {
        dragging = true;
        doc.getSelection()?.removeAllRanges();
        root.style.setProperty("--desk-drag-cursor", handlers.cursor ?? "grabbing");
        root.classList.add("is-grabbing");
        handlers.start?.(e);
      }
      m.preventDefault();
      handlers.move(dx, dy, m);
    };
    const up = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;
      cleanup();
      if (!dragging) return;
      // The click that follows a drag must not activate anything under the drop, nor the
      // double-click it ends when the press came soon after a click: a drag is never one.
      const swallow = (c: Event) => {
        c.preventDefault();
        c.stopImmediatePropagation();
      };
      win.addEventListener("click", swallow, { capture: true, once: true });
      win.addEventListener("dblclick", swallow, { capture: true, once: true });
      const timer = win.setTimeout(() => clearClick?.(), 0);
      clearClick = () => {
        win.clearTimeout(timer);
        win.removeEventListener("click", swallow, true);
        win.removeEventListener("dblclick", swallow, true);
        clearClick = undefined;
      };
      handlers.end(u.clientX - x0, u.clientY - y0, u);
    };
    cancel = abort;
    win.addEventListener("pointermove", move);
    win.addEventListener("pointerup", up);
    win.addEventListener("pointercancel", interrupted);
    win.addEventListener("blur", abort);
    win.addEventListener("keydown", key, true);
    handle.addEventListener("lostpointercapture", interrupted);
  };
  handle.addEventListener("pointerdown", down);
  return () => {
    handle.removeEventListener("pointerdown", down);
    cancel?.();
    clearClick?.();
  };
}
