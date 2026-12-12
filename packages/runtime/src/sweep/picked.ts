/**
 * What a sweep sees and picks (ADR 0296, ADR 0565): the windows of the desktop in front where the
 * compositor draws them, and the agents' floating profiles (ADR 0460) where they float. Windows are
 * read from the window manager's desk, not from the page's DOM: in the app each window lies in a
 * page of its own (ADR 0201), and on a zoomed canvas a normal window is drawn at the zoom, a
 * floating one as laid out (ADR 0550). One a gesture holds is where it is held; while the selection
 * moves as one, its windows are where the move takes them.
 */
import type { ShellCtx } from "../shell/context";
import { away, type Distance, movable, placementOf, zoomOf } from "./group";
import type { Box } from "./model";
import type { Seen } from "./snapshot";

type Seeing = Pick<ShellCtx, "store"> & Partial<Pick<ShellCtx, "held" | "pages">>;

/** Window `id`'s section, in its own page or in the desk's. */
function sectionOf(root: HTMLElement, id: string, ctx: Seeing): HTMLElement | null {
  if (ctx.pages) return ctx.pages.section(id, root);
  const all = root.querySelectorAll<HTMLElement>(".surface[data-surface]");
  return [...all].find((el) => el.dataset.surface === id) ?? null;
}

type Front = ReturnType<Seeing["store"]["get"]>["wm"]["front"][number];

/** Window `w` where it is drawn, in CSS pixels from the desk's top left: zoomed unless floating. */
function drawnBox(root: HTMLElement, ctx: Seeing, w: Front): Box {
  const s = ctx.store.get();
  const origin = root.getBoundingClientRect();
  const z = placementOf(s, w.id)?.floating ? 1 : zoomOf(s);
  const at = ctx.held?.rect(w.id) ?? w.rect;
  return { x: at.x * z - origin.left, y: at.y * z - origin.top, w: at.w * z, h: at.h * z };
}

/**
 * Whether the point (CSS pixels from the desk's top left) is on a window of the desktop in front,
 * where it is drawn, whether or not the desk can find its page: the empty desk is where none is.
 */
export function onAWindow(root: HTMLElement, ctx: Seeing, x: number, y: number): boolean {
  return ctx.store.get().wm.front.some((w) => {
    const box = drawnBox(root, ctx, w);
    return x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
  });
}

/**
 * The windows on screen, in CSS pixels from the desk's top left, where they are drawn; those the
 * selection holds `moved` further while it moves as one.
 */
export function windowsSeen(root: HTMLElement, ctx: Seeing, moved?: Distance): Seen[] {
  const s = ctx.store.get();
  const picked = new Set(s.sweep.selected);
  return s.wm.front.flatMap((w) => {
    const section = sectionOf(root, w.id, ctx);
    if (!section || section.hidden) return [];
    const p = placementOf(s, w.id);
    const held = ctx.held?.rect(w.id);
    const box = drawnBox(root, ctx, w);
    const goes = !held && picked.has(w.id) && p !== undefined && movable(p);
    const app = p?.app ?? w.id.split("#")[0] ?? w.id;
    const title = section.querySelector(".surface-title")?.textContent?.trim() || app;
    return [{ id: w.id, title, app, box: goes ? away(box, moved) : box }];
  });
}

/** The agents' floating profiles, by view, in CSS pixels from the desk's top left. */
export function floatsSeen(root: HTMLElement): Array<{ id: string; box: Box }> {
  const origin = root.getBoundingClientRect();
  return [...root.querySelectorAll<HTMLElement>(".agent-float[data-view]")].flatMap((el) => {
    const r = el.getBoundingClientRect();
    const id = el.dataset.view ?? "";
    if (!id || el.closest("[hidden]") || r.width <= 0 || r.height <= 0) return [];
    return [
      { id, box: { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height } },
    ];
  });
}

/** The selection, less what left it: windows no longer on the desktop in front, profiles put away. */
export function stillPicked(
  s: ReturnType<Seeing["store"]["get"]>,
): { selected: string[]; floats: string[] } | undefined {
  const here = new Set(s.wm.front.map((w) => w.id));
  const floating = new Set(s.floats.map((f) => f.view));
  const selected = s.sweep.selected.filter((id) => here.has(id));
  const floats = s.sweep.floats.filter((view) => floating.has(view));
  const same =
    selected.length === s.sweep.selected.length && floats.length === s.sweep.floats.length;
  return same ? undefined : { selected, floats };
}
