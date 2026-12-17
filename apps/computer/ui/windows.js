// The tools for other apps' windows (ADR 0476): list them with the displays they are on, place one
// on a display or a part of it, and act on one (close it, make it small, fill the screen). A call
// names a window by the number the OS gives it, else the front window of the app it names, else
// of the app in front.

/** @typedef {(method: string, params: Record<string, unknown>, invocation: any) => Promise<any>} Act */
/** @typedef {(method: string, params?: Record<string, unknown>) => Promise<any>} See */
/** @typedef {(wanted: unknown) => Promise<any>} AppOf */

/** The display that holds most of `frame`, else the main one. */
const displayOf = (/** @type {any[]} */ displays, /** @type {any} */ frame) => {
  const overlap = (/** @type {any} */ d) =>
    Math.max(
      0,
      Math.min(d.bounds.x + d.bounds.width, frame.x + frame.width) - Math.max(d.bounds.x, frame.x),
    ) *
    Math.max(
      0,
      Math.min(d.bounds.y + d.bounds.height, frame.y + frame.height) -
        Math.max(d.bounds.y, frame.y),
    );
  const best = [...displays].sort((a, b) => overlap(b) - overlap(a))[0];
  return best && overlap(best) > 0 ? best : displays.find((d) => d.main);
};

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
 * @param {See} see
 * @param {() => Promise<any[]>} running the running apps
 * @param {AppOf} app
 */
export function windowTools(act, see, running, app) {
  /** The window a call names: its id, else the front window of the app named or of the app in front. */
  const windowOf = async (/** @type {Record<string, any>} */ args) => {
    if (typeof args.window === "number") return args.window;
    const owner =
      args.app === undefined ? (await running()).find((a) => a.active) : await app(args.app);
    if (!owner) throw new Error(`${args.app ?? "No app"} is not running.`);
    const { windows } = await see("computer.windows", { all: true });
    const found = windows.find((/** @type {any} */ w) => w.pid === owner.pid && w.layer === 0);
    if (!found) throw new Error(`${owner.name} has no window.`);
    return found.id;
  };

  return {
    async windows(/** @type {Record<string, any>} */ args) {
      const seen = await see("computer.windows", args.all ? { all: true } : {});
      return {
        displays: seen.displays.map((/** @type {any} */ d) => ({
          id: d.id,
          frame: d.bounds,
          work: d.work ?? d.bounds,
          main: d.main,
        })),
        windows: seen.windows
          .filter((/** @type {any} */ w) => w.layer === 0)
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
      const window = await windowOf(args);
      const where = args.frame
        ? { frame: args.frame }
        : {
            ...(args.place ? { place: String(args.place) } : {}),
            ...(args.display === undefined ? {} : { display: Number(args.display) }),
          };
      const params = { window, act: "frame", ...where };
      return windowDone(await act("computer.windows.act", params, invocation));
    },
    async window(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      const window = await windowOf(args);
      const params = { window, act: String(args.act ?? "") };
      return windowDone(await act("computer.windows.act", params, invocation));
    },
  };
}
