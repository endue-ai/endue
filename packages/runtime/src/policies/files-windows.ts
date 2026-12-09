/**
 * Which window of its opener a file opens in (ADR 0212). An opener whose first surface says
 * `instances: "per-file"` opens each file in a window of its own while `desk.files.window` is
 * `per-file` (the default): a window of it that holds no file takes the file, else a new window
 * opens for it. A file the opener opens itself (Images walking a folder, Notes following a link)
 * stays in the window it was opened from. With `shared`, or for any other opener, the app's one
 * window shows every file, as before. A file's window closes with the file while another window of
 * its app stays; the app's last window stays as one window always did. A file a session puts back
 * opens in the window it was in, when that came back too (ADR 0456).
 */
import { type Buffer, type Buffers, windowOf } from "../buffers";
import { appOf, perFile } from "../instances";
import type { DeskContext } from "./context";

export const WINDOW_SETTING = "desk.files.window";

export interface FileWindows {
  /**
   * The window of `app` that opens a file, connected, and whether it opened for it. `ready`
   * turns the app on when it is off. `caller` is who asked to open the file, `window` the window
   * it was in when a session puts it back.
   */
  place(
    app: string,
    caller: string | undefined,
    ready: () => Promise<void>,
    window?: string,
  ): Promise<{ key: string; opened: boolean }>;
  /**
   * The file's buffer went into the list, or out of it again when its visit failed: its window
   * counts what it holds from the list now, and one opened for a file that did not open goes.
   */
  placed(key: string, opened: boolean): void;
  /** A buffer closed: its window goes too when it held one file and its app has another. */
  closed(buffer: Buffer): void;
}

export function fileWindows(ctx: DeskContext, list: Buffers): FileWindows {
  const { hub } = ctx;
  /** Windows chosen for a file whose buffer is not in the list yet. */
  const taken = new Set<string>();
  const holds = (key: string) => taken.has(key) || list.ofWindow(key).some((b) => !b.surface);
  const windows = (app: string) => ctx.instances?.(app) ?? [app];
  const perFileNow = (app: string) =>
    ctx.another !== undefined &&
    hub.settings.get(WINDOW_SETTING, "per-file") === "per-file" &&
    perFile(hub.apps.find((p) => p.id === app)?.manifest);

  return {
    async place(app, caller, ready, window) {
      const own = windows(app).find((key) => key === window);
      const later = own !== undefined && own !== app;
      // One window shows every file, as before.
      if (!perFileNow(app) && !later) {
        await ready();
        return { key: app, opened: false };
      }
      // A file the opener opens itself stays in the window it was opened from.
      if (caller === app && ctx.mounted(app))
        return { key: ctx.inUse?.(app) ?? app, opened: false };
      // Off: it comes on with its first window, which takes the file.
      if (!ctx.mounted(app)) await ready();
      const free = own ?? windows(app).find((key) => !holds(key));
      const key = free ?? ctx.another?.(app) ?? app;
      taken.add(key);
      try {
        await ctx.whenReady(key);
      } catch (error) {
        taken.delete(key);
        throw error;
      }
      return { key, opened: free === undefined || (later && perFileNow(app)) };
    },
    placed(key, opened) {
      taken.delete(key);
      // A window opened for a file that did not open shows nothing: it goes.
      if (opened && !holds(key) && windows(appOf(key)).includes(key)) ctx.unmount(key);
    },
    closed(buffer) {
      const key = windowOf(buffer);
      if (buffer.surface || buffer.path === undefined || !perFileNow(buffer.app)) return;
      const open = windows(buffer.app);
      if (open.length > 1 && open.includes(key) && !holds(key)) ctx.unmount(key);
    },
  };
}
