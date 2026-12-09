/**
 * A view that covers the desk (Today, Chats at a glance) goes when the person asks for a window,
 * which would open behind it. Its app's own `<id>.close` ends what it was doing, as Escape does.
 * `aside` tells it why: an app whose view holds the person's work only hides it and answers `kept`.
 * An overlay without that command stays (the palette, the first run), and so does the one that asks
 * the person.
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
      const kept = (answer: unknown) => (answer as { kept?: unknown } | null)?.kept === true;
      void commands.run(close, { aside: true }).then(
        (answer) => surfaces.keep(id, kept(answer)),
        () => {},
      );
    }
  };
}
