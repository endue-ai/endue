/**
 * A panel that floats beside its anchor: a field's list, a button's popover (ADR 0955). It is in the
 * browser's top layer where the engine has one (`popover="manual"`), so nothing that scrolls or clips
 * around the anchor cuts it, a dialog included; elsewhere it is where the sheet puts it. It keeps its
 * place while the page scrolls or its window changes size.
 */

export interface LayerPlace {
  /** The anchor's edge the panel's own edge is on. Its start when left out. */
  align?: "start" | "end";
  /** At least as wide as the anchor, as a field's list is. */
  fill?: boolean;
}

export interface Layer {
  /** Puts it in its place again, after what is in it has changed. */
  place(): void;
  close(): void;
}

/** From the anchor to the panel, and from the panel to the window's edge. */
const GAP = 4;
const EDGE = 8;

/**
 * Where a panel of `size` stands beside `anchor` in a window: under it, or over it when only there it
 * has room; `most` is the height it may have.
 */
export function layerAt(
  anchor: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
  size: { width: number; height: number },
  view: { width: number; height: number },
  align: "start" | "end" = "start",
): { left: number; top: number; most: number } {
  const under = view.height - anchor.bottom - GAP - EDGE;
  const over = anchor.top - GAP - EDGE;
  const below = size.height <= under || under >= over;
  const most = Math.max(0, below ? under : over);
  const height = Math.min(size.height, most);
  const left = align === "end" ? anchor.right - size.width : anchor.left;
  return {
    left: Math.max(EDGE, Math.min(left, view.width - size.width - EDGE)),
    top: below ? anchor.bottom + GAP : anchor.top - GAP - height,
    most,
  };
}

/** Shows `panel` beside `anchor`. */
export function openLayer(
  panel: HTMLElement,
  anchor: Element,
  { align = "start", fill = false }: LayerPlace = {},
): Layer {
  const view = panel.ownerDocument.defaultView;
  panel.hidden = false;
  if (!view || typeof panel.showPopover !== "function")
    return {
      place() {},
      close() {
        panel.hidden = true;
      },
    };
  panel.popover = "manual";
  panel.showPopover();
  const place = () => {
    const box = anchor.getBoundingClientRect();
    const still = { position: "fixed", inset: "auto", margin: "0", maxHeight: "" };
    Object.assign(panel.style, still, fill ? { minWidth: `${box.width}px` } : {});
    const size = { width: panel.offsetWidth, height: panel.offsetHeight };
    const at = layerAt(box, size, { width: view.innerWidth, height: view.innerHeight }, align);
    Object.assign(panel.style, { left: `${at.left}px`, top: `${at.top}px` });
    if (size.height > at.most) panel.style.maxHeight = `${at.most}px`;
  };
  place();
  // Scrolling inside the panel moves nothing around it.
  const follow = (event: Event) => {
    if (!(event.target instanceof view.Node && panel.contains(event.target))) place();
  };
  view.addEventListener("scroll", follow, { capture: true, passive: true });
  view.addEventListener("resize", place);
  return {
    place,
    close() {
      view.removeEventListener("scroll", follow, { capture: true });
      view.removeEventListener("resize", place);
      if (panel.isConnected && panel.matches(":popover-open")) panel.hidePopover();
      panel.hidden = true;
    },
  };
}
