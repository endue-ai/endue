/** Opening and closing a surface across the parts of the runtime that hold one (`runtime.ts`). */
import { takesBuffer } from "./edges";
import type { Frames } from "./frames/install";
import type { ShortcutRouter } from "./input";
import type { BuffersPolicy } from "./policies/buffers";
import type { DisplayPolicy } from "./policies/display";
import type { SurfaceHost, SurfaceSpec } from "./surfaces";
import type { WindowHost } from "./window-host";

export interface SurfaceOpenerDeps {
  root: HTMLElement;
  windows: WindowHost | undefined;
  surfaces: SurfaceHost;
  shortcuts: ShortcutRouter;
  display: DisplayPolicy;
  buffers: BuffersPolicy;
  frames: Frames;
  focus(id: string): unknown;
}

export function surfaceOpener(deps: SurfaceOpenerDeps) {
  const { root, windows, surfaces, shortcuts, display, buffers, frames } = deps;
  return {
    openSurface(spec: SurfaceSpec): void {
      const decision = display.decide(spec);
      const windowed = windows !== undefined && !["overlay", "bottom"].includes(decision.area);
      const placed = { ...spec, placement: decision.area };
      const section = surfaces.open(placed, windowed ? null : undefined);
      if (windowed) windows.adopt(placed, section);
      display.sizeEdge(section, decision);
      if ((windowed || takesBuffer(decision.area)) && !spec.hidden) {
        buffers.surfaceOpened(spec.id, spec.title);
      }
      const modal = root.querySelector(".desk-surface--overlay:not([hidden])");
      if (decision.focus && !spec.hidden && (decision.area === "overlay" || !modal)) {
        deps.focus(spec.id);
      }
      frames.opened(placed, windowed);
    },
    closeSurface(id: string): void {
      frames.closed(id);
      surfaces.close(id);
      windows?.release(id);
      buffers.surfaceClosed(id);
      if (shortcuts.focused === id) shortcuts.focus(null);
    },
  };
}
