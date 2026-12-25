/**
 * Paging her answers with a scroll: a swipe of the trackpad or a turn of the wheel over her answer
 * place goes to the answer before or after, one answer for each gesture, as the arrows do. Down and
 * a swipe to the left go to the newer one, up and to the right to the older one. A long answer
 * scrolls first: a gesture that begins where the answer, or a table in it, can still scroll that
 * way scrolls it and pages nothing, so reading to its end never flips to the next one; the next
 * gesture, at its end, pages. A pinch (ctrl), a field, and a place with one answer page nothing.
 */

/** How far a gesture goes, in pixels, before it pages. */
export const PAGE_PX = 50;
/** Wheel events further apart than this begin a new gesture: a trackpad's glide is one. */
export const GESTURE_GAP_MS = 250;
/** One line of a wheel that counts in lines (deltaMode 1), in pixels. */
const LINE_PX = 16;

export interface WheelPaging {
  /** The place: what scrolls inside it is looked for up to here. */
  edge: HTMLElement;
  /** Go to the answer `step` away; whether there was one. */
  go(step: -1 | 1): boolean;
  /** Whether there is more than one answer to page through now. */
  pages(): boolean;
  now?: () => number;
}

/** The place's wheel listener (add it with `passive: false`, for it to keep the desk still). */
export function wheelPager(paging: WheelPaging): (e: WheelEvent) => void {
  const now = paging.now ?? (() => performance.now());
  let last = Number.NEGATIVE_INFINITY;
  let gesture: { axis: "x" | "y"; scrolls: boolean; sum: number; spent: boolean } | undefined;
  return (e) => {
    const at = now();
    if (at - last > GESTURE_GAP_MS) gesture = undefined;
    last = at;
    if (e.ctrlKey || !paging.pages()) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
    const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? paging.edge.clientHeight : 1;
    const x = (e.deltaX || (e.shiftKey ? e.deltaY : 0)) * unit;
    const y = (e.shiftKey ? 0 : e.deltaY) * unit;
    if (!gesture) {
      if (!x && !y) return;
      const axis = Math.abs(x) > Math.abs(y) ? "x" : "y";
      const delta = axis === "x" ? x : y;
      gesture = { axis, scrolls: scrolls(target, paging.edge, axis, delta), sum: 0, spent: false };
    }
    if (gesture.scrolls) return;
    // Paging: the desk under the place neither scrolls nor pans with it.
    e.preventDefault();
    e.stopPropagation();
    if (gesture.spent) return;
    gesture.sum += gesture.axis === "x" ? x : y;
    if (Math.abs(gesture.sum) < PAGE_PX) return;
    gesture.spent = true;
    paging.go(gesture.sum > 0 ? 1 : -1);
  };
}

/** Whether something from `from` up to `edge` can still scroll `delta`'s way along `axis`. */
export function scrolls(
  from: Element | null,
  edge: HTMLElement,
  axis: "x" | "y",
  delta: number,
): boolean {
  const view = edge.ownerDocument.defaultView;
  for (let n: Element | null = from; n && n !== edge.parentElement; n = n.parentElement) {
    const style = view?.getComputedStyle(n);
    const overflow = axis === "y" ? style?.overflowY : style?.overflowX;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    const pos = axis === "y" ? n.scrollTop : n.scrollLeft;
    const room = axis === "y" ? n.scrollHeight - n.clientHeight : n.scrollWidth - n.clientWidth;
    if (room <= 1) continue;
    if (delta < 0 ? pos > 0 : pos < room - 1) return true;
  }
  return false;
}
