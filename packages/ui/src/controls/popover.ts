/**
 * A button's panel beside it (ADR 0955): a month to pick a day from, a few settings, more about a thing.
 * The focus goes into it and comes back to the button. It closes on Escape, on the button again, and on
 * a press or a focus elsewhere; those leave the focus where the person put it.
 */
import { activeIn, focusables } from "../elements/base";
import { type Layer, type LayerPlace, openLayer } from "../layer";

export interface PopoverOptions extends LayerPlace {
  /** What it stands beside; the button when left out. */
  anchor?: Element;
  /** Called before it shows, to draw what is in it. */
  opens?: () => void;
  /** What has the focus first; the first control in it when left out. */
  focus?: () => HTMLElement | null | undefined;
  closed?: () => void;
}

export interface Popover {
  readonly isOpen: boolean;
  open(): void;
  /** Closes it and gives the focus back to the button. */
  close(): void;
}

let last = 0;

/** Opens `panel` beside `button` when the button is pressed. The panel needs a name (`aria-label`). */
export function popover(
  button: HTMLElement,
  panel: HTMLElement,
  options: PopoverOptions = {},
): Popover {
  const doc = button.ownerDocument;
  last += 1;
  panel.id ||= `desk-popover-${last}`;
  panel.hidden = true;
  if (!panel.hasAttribute("role")) panel.setAttribute("role", "dialog");
  if (!panel.hasAttribute("tabindex")) panel.tabIndex = -1;
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", panel.id);
  let layer: Layer | undefined;

  const holds = (target: EventTarget | null) =>
    [button, panel].some((part) => part === target || part.contains(target as Node | null));
  const elsewhere = (event: PointerEvent) => {
    if (!event.composedPath().some((part) => part === button || part === panel)) close(false);
  };
  const close = (back = true) => {
    if (!layer) return;
    doc.removeEventListener("pointerdown", elsewhere, true);
    const inside = panel.contains(activeIn(panel));
    layer.close();
    layer = undefined;
    button.setAttribute("aria-expanded", "false");
    if (back && inside) button.focus();
    options.closed?.();
  };
  const open = () => {
    if (layer) return;
    options.opens?.();
    layer = openLayer(panel, options.anchor ?? button, options);
    button.setAttribute("aria-expanded", "true");
    (options.focus?.() ?? focusables(panel)[0] ?? panel).focus();
    doc.addEventListener("pointerdown", elsewhere, true);
  };
  button.addEventListener("click", () => (layer ? close() : open()));
  for (const part of [button, panel])
    part.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !layer) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    });
  panel.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !holds(event.relatedTarget)) close(false);
  });
  return {
    get isOpen() {
      return layer !== undefined;
    },
    open,
    close: () => close(),
  };
}
