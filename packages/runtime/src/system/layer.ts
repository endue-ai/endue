/**
 * The system layer: the desk's own controls, which no mode can move, hide or replace. The mode switcher
 * (top left), desktop switcher (top right), shortcut bar and agent bar (left, ADR 0274) and personal
 * controls (bottom left) stay
 * above everything a mode lays out. Modes decide the layer below: surfaces, Eris, the rail, the drawer.
 * In safe mode a badge sits top centre (ADR 0061). Eris's seat sits there too while the edges keep
 * five places and she holds the rest (`Seat.ts`, ADR 0841).
 */

import { mountDesignStudio } from "../design-studio/studio";
import type { ShellCtx } from "../shell/context";
import { mountDesktops } from "../shell/Desktops";
import { h } from "../shell/dom";
import { mountModes } from "../shell/Modes";
import { byRole } from "../shell/roles";
import { mountSeat } from "../shell/Seat";
import { mountSideBar } from "../shell/SideBar";
import type { StartInfo } from "../start";
import { mountThemeStudio } from "../theme-studio/studio";
import { mountAccountBar } from "./AccountBar";
import { mountShortcutBar } from "./ShortcutBar";
import { mountSafeBadge } from "./safe-mode";

export function mountSystemLayer(
  root: HTMLElement,
  ctx: ShellCtx,
  safe?: StartInfo["safe"],
): () => void {
  const layer = h("div", { class: "layer layer-system", "data-layer": "system" });
  root.append(layer);
  const parts = [
    mountModes(layer, ctx),
    // After the profiles and before the desktops, for the keyboard as on the screen.
    mountSeat(layer, ctx),
    mountDesktops(layer, ctx),
    // Above the agent bar, and before it for the keyboard (ADR 0274).
    mountShortcutBar(layer, ctx),
    byRole(layer, "role:agents", ctx.runtime.settings, (at) => mountSideBar(at, ctx)),
    mountAccountBar(layer, ctx),
  ];
  parts.push(mountSafeBadge(layer, ctx, safe));
  // The theme studio is the desk's own window too (ADR 0056); desk.theme.studio opens it. Closed
  // with nothing to go back to, it leaves the focus on the avatar, whose menu holds Settings.
  const studio = mountThemeStudio(root, {
    themes: ctx.runtime.themes,
    commands: ctx.runtime.commands,
    lang: () => ctx.store.get().lang,
    fallback: () => layer.querySelector<HTMLElement>(".account-profile") ?? root,
    io: () => ctx.runtime.themes.io(),
  });
  // The design system studio beside it (ADR 0090); desk.design.studio opens it.
  const designStudio = mountDesignStudio(root, {
    designs: ctx.runtime.designs,
    commands: ctx.runtime.commands,
    lang: () => ctx.store.get().lang,
    fallback: () => layer.querySelector<HTMLElement>(".account-profile") ?? root,
    brain: () => ctx.runtime.themes.brain(),
  });
  return () => {
    designStudio.dispose();
    studio.dispose();
    for (const off of parts) off();
    layer.remove();
  };
}
