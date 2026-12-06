/**
 * The Place group of a window's menu (#1016): the eight parts of the desk a window can fill (ADR
 * 0128), each a small picture of the desk with that part filled, in a 4 × 2 grid under Maximize or
 * restore: the halves in the first row, the quarters in the second. Each is a menu item named by its
 * place, and snaps the menu's own window, not whichever is in use. The arrow keys move along a row,
 * between the two rows, and out of the grid above and below it (`placeStep`).
 */
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import { SNAPS } from "../shell/window-commands";
import type { Fill } from "../wm/types";
import { tx } from "./actions";
import type { DesktopsCopyKey } from "./copy";

/** The places a row of the grid holds. */
const COLUMNS = 4;

/** Each part's name, in the menu's order (the snaps' own). */
const NAMES: Record<Fill, DesktopsCopyKey> = {
  full: "maximize",
  left: "placeLeft",
  right: "placeRight",
  top: "placeTop",
  bottom: "placeBottom",
  "top-left": "placeTopLeft",
  "top-right": "placeTopRight",
  "bottom-left": "placeBottomLeft",
  "bottom-right": "placeBottomRight",
};

/** The Place group: one picture per snap, each running `place` with its part. */
export function windowPlaces(ctx: ShellCtx, place: (fill: Fill) => void): HTMLElement {
  const items = SNAPS.map(([, , , fill], index) => {
    const name = tx(ctx, NAMES[fill]);
    return h(
      "button",
      {
        class: "menu-item place",
        type: "button",
        role: "menuitem",
        "aria-label": name,
        title: name,
        "data-key": `menu-place-${fill}`,
        "data-place": String(index),
        "data-fill": fill,
        onClick: () => place(fill),
      },
      h("span", { class: "place-desk", "aria-hidden": "true" }, h("span", { class: "place-part" })),
    );
  });
  return h(
    "div",
    { class: "window-places", role: "group", "aria-label": tx(ctx, "place") },
    ...items,
  );
}

/**
 * Where an arrow key moves from `items[at]`, a place of the grid: along its row (stopping at the
 * ends), to the other row, or out of the grid to the item before or after it. `undefined` for any
 * other item or key, which the menu walks in a line.
 */
export function placeStep(items: HTMLElement[], at: number, key: string): number | undefined {
  const here = items[at];
  if (!here?.classList.contains("place")) return undefined;
  const index = Number(here.dataset.place);
  const first = at - index;
  const column = index % COLUMNS;
  const top = index < COLUMNS;
  if (key === "ArrowLeft") return column > 0 ? at - 1 : at;
  if (key === "ArrowRight") return column < COLUMNS - 1 ? at + 1 : at;
  if (key === "ArrowDown") return top ? at + COLUMNS : first + SNAPS.length;
  if (key === "ArrowUp") return top ? first - 1 : at - COLUMNS;
  return undefined;
}
