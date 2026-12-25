/**
 * The strip under the canvas map at the bottom right (issue 296, design in issue 291, ADR 0253):
 * the name of the desktop in front, the Drawer button with its count, and the way back to the canvas's origin.
 * The compositor draws the map (issue 54, ADR 0161) 64 above the app's bottom; the strip fills the 32
 * under it, as wide (`scale.css`), so the two read as one card. It stays while the map is folded,
 * so both buttons are always reachable, and goes past the right edge with the rail while a window
 * fills the app (`away.ts`). The origin button is there at the origin too, disabled; it takes a
 * zoomed canvas back to 100% as well (ADR 0550). The person
 * resizes the map from its left and top edges (ADR 0273): the strip, and what keeps clear of it,
 * follow the width the compositor says (`--map-width` on the document, read by `scale.css`).
 */
import { desktopId, desktopsOf, edit } from "./actions";
import type { ShellCtx } from "./context";
import { mountDrawer } from "./Drawer";
import { h } from "./dom";
import { icon } from "./icons";
import { panOf } from "./Pan";
import type { DeskState } from "./state";

/** The map's box round its canvas: 5 of padding each side (`draw_map.rs`' PAD). */
const MAP_PAD = 10;
/** The narrowest and widest canvas the compositor draws (`desk_wm::MAP_LEAST`, `MAP_MOST`). */
const MAP_LEAST = 144;
const MAP_MOST = 480;

/** The canvas's zoom of the desktop in front: 1 at 100% (ADR 0550). */
export const zoomOf = (s: DeskState): number => s.zoom[desktopId(s)] ?? 1;

/** A canvas width the person gave the map, as the compositor holds it; `null` for no number. */
export function mapWidthOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(MAP_MOST, Math.max(MAP_LEAST, Math.round(value)));
}

/** How the desktop in front reads: its own name once it has one, else "Desktop 2". */
export function frontName(ctx: Pick<ShellCtx, "tr">, s: DeskState): string {
  const list = desktopsOf(s);
  const id = desktopId(s);
  const at = list.findIndex((d) => d.id === id);
  const n = at + 1;
  const d = list[at];
  return !d || d.name === String(n) ? ctx.tr("desktop", { n: Math.max(n, 1) }) : d.name;
}

export function mountMapStrip(root: HTMLElement, ctx: ShellCtx): () => void {
  const name = h("span", { class: "map-strip-name" });
  const el = h("div", { class: "map-strip", role: "group" }, name);
  root.append(el);
  const drawer = mountDrawer(el, ctx);
  const reset = h(
    "button",
    {
      class: "canvas-reset icon-button",
      type: "button",
      onClick: () => edit(ctx, { op: "pan", to: { x: 0, y: 0 } }, { op: "zoom", to: 1 }),
    },
    icon("target", 18),
  );
  el.append(reset);

  const draw = () => {
    const s = ctx.store.get();
    el.setAttribute("aria-label", ctx.tr("mapStrip"));
    const named = frontName(ctx, s);
    name.textContent = named;
    name.title = named;
    // At the origin at 100% there is nowhere to go back to: disabled, out of the tab order, never
    // gone.
    const pan = panOf(s);
    reset.disabled = !pan.x && !pan.y && zoomOf(s) === 1;
    reset.title = ctx.tr("resetPan");
    reset.setAttribute("aria-label", ctx.tr("resetPan"));
    el.classList.toggle("is-map-folded", s.mapFolded);
    if (s.mapWidth === null) page.style.removeProperty("--map-width");
    else page.style.setProperty("--map-width", `${s.mapWidth + MAP_PAD}px`);
  };
  const page = root.ownerDocument.documentElement;
  draw();
  const off = ctx.store.watch(
    (s) => [s.pan, s.zoom, s.desktop, s.wm.desktops, s.wm.here, s.lang, s.mapFolded, s.mapWidth],
    draw,
  );
  return () => {
    off();
    page.style.removeProperty("--map-width");
    drawer();
    el.remove();
  };
}
