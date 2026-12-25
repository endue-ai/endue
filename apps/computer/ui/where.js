// What a look pictures (ADR 0898, ADR 0900): the display the app's front window is on, the display
// she names, or one window alone: an app behind the person's, the only app the person's list lets
// her see there, or the one window they keep her to.

/** @typedef {(method: string, params?: Record<string, unknown>) => Promise<any>} See */
/** @typedef {import("./pictures.js").Rect} Rect */
/**
 * @typedef {{ target?: object, bounds?: Rect, front?: Rect, display?: number, window?: number,
 *   displays: any[] }} Where
 *   `target` as computer.screenshot takes it (none: the main display), the area it shows, the
 *   app's front window, and the display or the window it is
 */

/** The display that holds most of `frame`, else the main one. */
export const displayOf = (/** @type {any[]} */ displays, /** @type {any} */ frame) => {
  const along = (/** @type {"x" | "y"} */ from, /** @type {"width" | "height"} */ size) => {
    return (/** @type {any} */ d) =>
      Math.min(d.bounds[from] + d.bounds[size], frame[from] + frame[size]) -
      Math.max(d.bounds[from], frame[from]);
  };
  const [across, down] = [along("x", "width"), along("y", "height")];
  const overlap = (/** @type {any} */ d) => Math.max(0, across(d)) * Math.max(0, down(d));
  const best = [...displays].sort((a, b) => overlap(b) - overlap(a))[0];
  return best && overlap(best) > 0 ? best : displays.find((d) => d.main);
};

/** The front window of app `pid` among `windows`, which come front to back. */
export const frontOf = (/** @type {any[]} */ windows, /** @type {number | undefined} */ pid) =>
  windows.find((w) => w.pid === pid && w.layer === 0 && w.onScreen !== false);

/** How far two frames of one window may lie apart, in points. */
const NEAR = 2;

/**
 * Where to read running app `pid`: its window nearest the front. Read whole, an app tells its menus before
 * most of what its window holds. The app itself where it shows no window.
 * @param {See} see
 * @param {number} pid
 * @returns {Promise<{ pid: number, path: number[] }>}
 */
export async function windowRoot(see, pid) {
  const root = { pid, path: [] };
  const [{ nodes }, { windows }] = await Promise.all([
    see("computer.ax.tree", { root, depth: 1, nodes: 60 }).catch(() => ({ nodes: [] })),
    arranged(see),
  ]);
  const own = nodes.filter((/** @type {any} */ e) => e.path.length && /window$/i.test(e.role));
  const front = frontOf(windows, pid)?.bounds;
  const sides = /** @type {const} */ (["x", "y", "width", "height"]);
  const is = (/** @type {any} */ { frame }) =>
    front && frame && sides.every((side) => Math.abs(frame[side] - front[side]) <= NEAR);
  const window = own.find(is) ?? own.find((/** @type {any} */ e) => e.focused) ?? own[0];
  return window ? { pid, path: window.path } : root;
}

const alone = (/** @type {any} */ window, /** @type {any[]} */ displays) => ({
  target: { window: window.id },
  bounds: window.bounds,
  front: window.bounds,
  window: window.id,
  displays,
});

/**
 * The windows and displays now; none where the system cannot list them, so that only the main
 * display can be pictured.
 * @param {See} see
 */
async function arranged(see) {
  try {
    const { windows, displays } = await see("computer.windows");
    return { windows, displays };
  } catch {
    return { windows: [], displays: [] };
  }
}

/**
 * @param {See} see
 * @param {{ app?: any, front?: any, display?: unknown, narrow: boolean }} asked `app` the one she
 *   named, `front` the one in front, `narrow` whether the person's app list is in force
 * @returns {Promise<Where>}
 */
export async function whereToLook(see, { app, front, display, narrow }) {
  const [{ only }, { windows, displays }] = await Promise.all([
    see("computer.permissions.status"),
    arranged(see),
  ]);
  if (only) return alone(only, displays);
  if (display !== undefined) {
    const chosen = displays.find((/** @type {any} */ d) => d.id === Number(display));
    if (!chosen) {
      const ids = displays.map((/** @type {any} */ d) => d.id).join(", ");
      throw new Error(`There is no display ${display}. The displays are ${ids}.`);
    }
    const shown = app ?? front;
    const window = frontOf(windows, shown?.pid);
    return {
      ...(chosen.main ? {} : { target: { display: chosen.id } }),
      bounds: chosen.bounds,
      ...(window ? { front: window.bounds } : {}),
      display: chosen.id,
      displays,
    };
  }
  const window = frontOf(windows, (app ?? front)?.pid);
  // An app behind the person's is pictured through its own window, which the window in front does
  // not hide (ADR 0830); an app list lets no other app's window into the picture.
  if (window && ((app && !app.active) || narrow)) return alone(window, displays);
  const on = window ? displayOf(displays, window.bounds) : displays.find((d) => d.main);
  return {
    ...(on && !on.main ? { target: { display: on.id } } : {}),
    ...(on ? { bounds: on.bounds, display: on.id } : {}),
    ...(window ? { front: window.bounds } : {}),
    displays,
  };
}

/**
 * The app she named, if any, the one in front or that one, and what to picture of it.
 * @param {import("./looking.js").Desk} desk
 */
export const aiming =
  ({ see, narrow, named, running }) =>
  async (/** @type {Record<string, any>} */ args) => {
    const app = args.app === undefined ? undefined : await named(args.app);
    const front = app?.active ? app : (await running()).find((a) => a.active);
    const where = await whereToLook(see, { app, front, display: args.display, narrow: narrow() });
    return { app, front: app ?? front, where };
  };

/** The part of `a` that is in `b` too; `a` alone without a `b`. */
export function shared(/** @type {Rect} */ a, /** @type {Rect | undefined} */ b) {
  if (!b) return a;
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}
