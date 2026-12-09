/**
 * The shell as the runtime's window host (ADR 0040): an app's centre or floating surface arrives
 * as a detached section and goes into a shell window's pane, where it stays while the window does.
 * The sections are kept here; the window manager (crates/desk-wm, #83) is told which surfaces
 * arrived and went, and gives each window its slot. Which windows keep a live frame is the window
 * manager host's to say (`WindowManagerHost.live`, ADR 0151); a desk without one keeps them all.
 */
import type { WindowHost } from "../runtime";
import { windowsOf } from "../shell/actions";
import { h } from "../shell/dom";
import type { Store } from "../shell/state";
import type { SurfaceSpec } from "../surfaces";
import { windowHints } from "../wm/hints";
import type { WindowManagerHost } from "../wm/host";

export interface AppWindows extends WindowHost {
  /** The element a pane shows for app surface `id`: the runtime's section, once it arrived. */
  body(id: string, parent?: HTMLElement): HTMLElement;
  /** Whether the runtime handed surface `id` over (its window shows the app, not "off"). */
  has(id: string): boolean;
}

export function appWindows(
  store: Store,
  wm: () => WindowManagerHost,
  show?: (id: string) => undefined | Promise<unknown>,
): AppWindows {
  const sections = new Map<string, HTMLElement>();
  const containers = new Map<string, HTMLElement>();
  /** Each surface as it was handed over. A surface handed over again keeps its slot. */
  const specs = new Map<string, SurfaceSpec>();
  const hand = (spec: SurfaceSpec) => {
    specs.set(spec.id, spec);
    const window = windowHints(spec.window, spec.placement);
    void wm().edit([{ op: "adopt", id: spec.id, title: spec.title, ...(window && { window }) }]);
  };
  return {
    show: (id) => (sections.has(id) ? show?.(id) : undefined),
    adopt(spec, section) {
      sections.set(spec.id, section);
      // A pane already waiting for it (a profile placed the app before it mounted) takes it now.
      const container = containers.get(spec.id);
      if (container && section.parentElement !== container) container.append(section);
      hand(spec);
    },
    retitle(id, title) {
      const spec = specs.get(id);
      if (spec && spec.title !== title) hand({ ...spec, title });
    },
    release(id) {
      sections.delete(id);
      containers.delete(id);
      specs.delete(id);
      void wm().edit([{ op: "release", id }]);
    },
    body(id, parent) {
      const el = h("div", { class: "app-pane" });
      containers.set(id, el);
      parent?.append(el);
      const section = sections.get(id);
      if (
        section?.isConnected &&
        el.isConnected &&
        section.ownerDocument === el.ownerDocument &&
        el.moveBefore
      ) {
        // Moving an iframe within a connected document keeps its running page.
        el.moveBefore(section, null);
      } else if (section) el.append(section);
      return el;
    },
    has: (id) => sections.has(id),
    live: () => wm().live?.(),
    // After the store's change is drawn: the shell draws its windows as the store changes.
    onChange: (listener) => {
      const offs = [
        store.watch(
          (s) => [windowsOf(s), s.focused, s.desktop, s.pan, s.adopted, s.drawer],
          () => queueMicrotask(listener),
        ),
        wm().onLive?.(listener),
      ];
      return () => {
        for (const off of offs) off?.();
      };
    },
  };
}
