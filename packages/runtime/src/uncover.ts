/**
 * A view that covers the desk (Today, Chats at a glance) goes when the person asks for a window,
 * which would open behind it. It goes as Escape puts it away: its app's own `<id>.close` ends what
 * it was doing. An overlay without that command stays (the palette, the first run), and so does the
 * one that asks the person.
 */
import type { Commands } from "./commands";
import type { SurfaceHost } from "./surfaces";

/** Puts the views away for `window`, unless that is an overlay itself; null: the shell draws it. */
export type Uncover = (window?: string | null) => void;

export function uncover(surfaces: SurfaceHost, commands: Commands): Uncover {
  return (window) => {
    if (window && surfaces.overlay(window)) return;
    for (const id of surfaces.covering()) {
      const close = `${id}.close`;
      if (!commands.has(close)) continue;
      // At once: the app's answer takes a moment, and the window is there already.
      surfaces.show(id, false);
      void commands.run(close).catch(() => {});
    }
  };
}
