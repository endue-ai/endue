// The tools for other apps' windows (ADR 0476): list them with the displays they are on, place one
// on a display or a part of it, and act on one (close it, make it small, fill the screen). A call
// names a window by the number the OS gives it, else the front window of the app it names, else
// of the app in front. While the person keeps her to one window (ADR 0900), it is the only one listed.
// An app's front window is the first one on the screen, and only with none on it a minimised window
// or one on another Space (for a restore the other way round). A window the app does not show to
// Accessibility gives way to the next of the same kind, so a hidden helper window never stops the act.
import { displayOf } from "./where.js";

/** @typedef {(method: string, params: Record<string, unknown>, invocation: any) => Promise<any>} Act */

/** How many of an app's windows an act tries before it gives up. */
const TRIES = 3;

/** What a window act tells the agent: what it did, and the window after (none once closed). */
function windowDone(/** @type {any} */ result) {
  const window = result.window;
  return {
    summary: result.summary,
    ...(window ? { window: { window: window.id, frame: window.bounds } } : {}),
  };
}

/**
 * @param {Act} act
 * @param {Pick<import("./looking.js").Desk, "see" | "tell">} desk
 * @param {{ running(): Promise<any[]>, app(wanted: unknown): Promise<any> }} apps
 */
export function windowTools(act, { see, tell }, { running, app }) {
  /**
   * The windows a call may mean, the likeliest first: the one it names, else those of the app it
   * names or of the app in front that are on the screen, else those off it (the other way round for
   * a restore).
   */
  const windowsOf = async (/** @type {Record<string, any>} */ args, kind = "") => {
    if (typeof args.window === "number") return [args.window];
    const owner =
      args.app === undefined ? (await running()).find((a) => a.active) : await app(args.app);
    if (!owner) throw new Error(`${args.app ?? "No app"} is not running.`);
    const { windows } = await see("computer.windows", { all: true });
    const mine = windows.filter(
      (/** @type {any} */ w) =>
        w.pid === owner.pid && w.layer === 0 && w.bounds.width > 0 && w.bounds.height > 0,
    );
    const shown = mine.filter((/** @type {any} */ w) => w.onScreen);
    const away = mine.filter((/** @type {any} */ w) => !w.onScreen);
    const first = kind === "restore" ? away : shown;
    const ordered = first.length ? first : kind === "restore" ? shown : away;
    if (ordered.length === 0) throw new Error(`${owner.name} has no window.`);
    return ordered.slice(0, TRIES).map((/** @type {any} */ w) => w.id);
  };

  /** The act on the likeliest window, then on the next where the app does not show one to Accessibility. */
  const onWindow = async (
    /** @type {Record<string, any>} */ args,
    /** @type {Record<string, unknown>} */ params,
    /** @type {any} */ invocation,
  ) => {
    const ids = await windowsOf(args, String(params.act));
    for (const [i, window] of ids.entries()) {
      try {
        return windowDone(await act("computer.windows.act", { window, ...params }, invocation));
      } catch (error) {
        const unseen = /** @type {any} */ (error)?.code === "not_found" && i < ids.length - 1;
        if (!unseen || !String(/** @type {any} */ (error)?.message).includes("Accessibility"))
          throw error;
      }
    }
    throw new Error("No window took the act.");
  };

  return {
    async windows(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      const [{ only }, seen] = await Promise.all([
        see("computer.permissions.status"),
        tell(invocation)("computer.windows", args.all ? { all: true } : {}),
      ]);
      return {
        displays: seen.displays.map((/** @type {any} */ d) => ({
          id: d.id,
          frame: d.bounds,
          work: d.work ?? d.bounds,
          main: d.main,
        })),
        windows: seen.windows
          .filter((/** @type {any} */ w) => w.layer === 0 && (!only || w.id === only.id))
          .map((/** @type {any} */ w) => ({
            window: w.id,
            app: w.app,
            bundleId: w.bundleId,
            ...(w.title ? { title: w.title } : {}),
            frame: w.bounds,
            display: displayOf(seen.displays, w.bounds)?.id,
            ...(w.onScreen ? {} : { minimized: true }),
          })),
      };
    },
    async place(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      const where = args.frame
        ? { frame: args.frame }
        : {
            ...(args.place ? { place: String(args.place) } : {}),
            ...(args.display === undefined ? {} : { display: Number(args.display) }),
          };
      return onWindow(args, { act: "frame", ...where }, invocation);
    },
    async window(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      return onWindow(args, { act: String(args.act ?? "") }, invocation);
    },
  };
}
