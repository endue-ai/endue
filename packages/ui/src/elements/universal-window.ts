// A long list drawn in a window: only the rows in view and a fixed overscan are in the document, each
// at its place in a box as tall as all of them, so 500 runs scroll at the cost of a few rows. A
// scroll step adds the rows that came into reach and removes the ones that left it; the rest stay.

/** From this many rows a list is windowed; below it every row is drawn. */
export const WINDOW_FROM = 100;
/** Rows drawn beyond each edge of the view. */
export const OVERSCAN = 8;

export interface RowWindow {
  /** The indexes drawn now, in order. */
  drawn(): number[];
  /** Draw what is in reach of the scroller's view now. */
  update(): void;
  dispose(): void;
}

/**
 * Draw `count` rows of `height` pixels in `list`, as far as `scroller` shows them. `draw` makes row
 * `index`'s node; `drop` hears a node taken out.
 */
export function rowWindow(
  list: HTMLElement,
  scroller: HTMLElement,
  count: number,
  height: number,
  draw: (index: number) => HTMLElement,
  drop: (node: HTMLElement) => void,
): RowWindow {
  const nodes = new Map<number, HTMLElement>();
  list.setAttribute("data-windowed", "");
  list.setAttribute("style", `position: relative; height: ${count * height}px`);
  const update = () => {
    // The list may start below the scroller's top (a title, another list above it).
    const offset = (list.offsetTop ?? 0) - (scroller.offsetTop ?? 0);
    const top = Math.max(0, (scroller.scrollTop ?? 0) - offset);
    const view = scroller.clientHeight || height * OVERSCAN;
    const first = Math.max(0, Math.floor(top / height) - OVERSCAN);
    const last = Math.min(count, Math.ceil((top + view) / height) + OVERSCAN);
    for (const [index, node] of nodes) {
      if (index >= first && index < last) continue;
      nodes.delete(index);
      node.remove();
      drop(node);
    }
    for (let index = first; index < last; index += 1) {
      if (nodes.has(index)) continue;
      const node = draw(index);
      const place = `position: absolute; inset-inline: 0; top: ${index * height}px`;
      node.setAttribute("style", `${place}; height: ${height}px`);
      node.setAttribute("aria-setsize", String(count));
      node.setAttribute("aria-posinset", String(index + 1));
      nodes.set(index, node);
      // In index order, so reading and tabbing follow the list.
      const after = [...nodes.keys()].filter((i) => i > index).sort((a, b) => a - b)[0];
      putBefore(list, node, after === undefined ? null : (nodes.get(after) ?? null));
    }
  };
  scroller.addEventListener("scroll", update);
  update();
  return {
    drawn: () => [...nodes.keys()].sort((a, b) => a - b),
    update,
    dispose: () => scroller.removeEventListener("scroll", update),
  };
}

function putBefore(list: HTMLElement, node: HTMLElement, next: HTMLElement | null): void {
  // A small DOM without insertBefore (the elements' test DOM) takes every row at the end.
  if (next && typeof list.insertBefore === "function") list.insertBefore(node, next);
  else list.append(node);
}
