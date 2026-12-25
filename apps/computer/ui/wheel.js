// Turning the wheel in an app's window (ADR 0985, ADR 1015): where the window stands, behind the
// person's too, at a place of it that no other window covers. One that shows none of its page comes
// forward first. All the way goes through a page to its end.
import { gaveFront } from "./behind.js";
import { done } from "./done.js";
import { centre, holds } from "./pictures.js";
import { displayOf, frontOf, shared } from "./where.js";

/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./views.js").Invocation} Invocation */
/** @typedef {import("./pictures.js").Point} Point */
/** @typedef {{ at: Point, seen?: { window?: number } }} Place where she says it turns */
/**
 * @typedef {{ forward(app: any, invocation: Invocation): Promise<any>,
 *   spot(args: Args, invocation: Invocation): Promise<Place> }} Ways `forward` has an app in front and
 *   answers the one it took the front from
 */

/** All the way up or down: the lines of one act, as many as the core takes, and how many acts and how
 *  long it goes on for, as what loads more at its end has none. */
const ALL = { lines: 100, acts: 20, ms: 4000 };

/** Where in a window its page is looked for, across and down: in its middle, over and under that, then
 *  beside it. What stands along its edges is a list or a bar more often than the page. */
const ACROSS = [0.5, 0.65, 0.35];
const DOWN = [0.5, 0.3, 0.7];

/** The windows, front to back, that take what comes to a place `window` has too. One over all the others
 *  and as large as a display lets it through: the Dock has one, and the desk for its light. */
function over(
  /** @type {any} */ window,
  /** @type {any[]} */ windows,
  /** @type {any[]} */ displays,
) {
  const whole = (/** @type {any} */ { bounds }) =>
    displays.some((d) => bounds.width >= d.bounds.width && bounds.height >= d.bounds.height);
  const takes = (/** @type {any} */ w) => w.layer === 0 || (w.layer > 0 && !whole(w));
  return windows.slice(0, windows.indexOf(window)).filter((w) => w.onScreen !== false && takes(w));
}

/** A place in the page of `window` that none of `above` covers, else its middle. */
function showing(
  /** @type {any} */ window,
  /** @type {any[]} */ above,
  /** @type {any[]} */ displays,
) {
  const part = shared(window.bounds, displayOf(displays, window.bounds)?.bounds);
  const places = ACROSS.flatMap((across) =>
    DOWN.map((down) => ({ x: part.x + part.width * across, y: part.y + part.height * down })),
  );
  return places.find((at) => !above.some((w) => holds(w.bounds, at))) ?? centre(part);
}

/**
 * The scroll of `acting.js`.
 * @param {import("./acting.js").Act} act
 * @param {Pick<Desk, "see" | "running" | "named" | "now">} desk
 * @param {Ways} ways
 */
export function wheel(act, { see, running, named, now = Date.now }, { forward, spot }) {
  /**
   * Where the wheel turns for `app` as its windows stand, at `place` where she says one, and whether the
   * window shows there; `undefined` for an app with no window there.
   */
  const aimed = async (/** @type {any} */ app, /** @type {Place | undefined} */ place) => {
    const { windows, displays } = await see("computer.windows");
    const [meant, at] = [place?.seen?.window, place?.at];
    const there = (/** @type {any} */ w) =>
      w.pid === app.pid && w.onScreen !== false && holds(w.bounds, /** @type {Point} */ (at));
    const window = at
      ? (windows.find((/** @type {any} */ w) => w.id === meant) ?? windows.find(there))
      : frontOf(windows, app.pid);
    if (!window) return undefined;
    const above = over(window, windows, displays);
    const to = at ?? showing(window, above, displays);
    const shows = window.onScreen !== false && !above.some((w) => holds(w.bounds, to));
    return { where: { at: to, seen: { window: window.id } }, shows };
  };

  /** The app whose window she was shown alone, when she says a place on that picture. */
  const shown = async (/** @type {number | undefined} */ id) => {
    if (id === undefined) return undefined;
    const { windows } = await see("computer.windows");
    const pid = windows.find((/** @type {any} */ w) => w.id === id)?.pid;
    return (await running()).find((app) => app.pid === pid);
  };

  return async (/** @type {Args} */ args, /** @type {Invocation} */ invocation) => {
    const placed = ["n", "element", "x", "y"].some((key) => args[key] !== undefined);
    const place = placed ? await spot(args, invocation) : undefined;
    const meant = place?.seen?.window;
    const app = args.app === undefined ? await shown(meant) : await named(args.app);
    const lines = args.to === "top" ? -ALL.lines : ALL.lines;
    const [dx, dy] = args.to === undefined ? [args.dx ?? 0, args.dy ?? 0] : [0, lines];
    /** @type {{ at?: Point, seen?: { window: number } }} */
    let where = { ...(place && { at: place.at }), ...(meant && { seen: { window: meant } }) };
    const turn = () => act("computer.input.scroll", { ...where, dx, dy }, invocation);

    /** @type {any} the one an app that had to come forward took the front from */
    let front;
    const within = async () => {
      let aim = await aimed(app, place);
      if (aim?.shows) {
        where = aim.where;
        try {
          return await turn();
        } catch (error) {
          // Something the list does not tell of is over it after all.
          if (app.active || /** @type {any} */ (error)?.code !== "not_found") throw error;
        }
      }
      if (!app.active) {
        front = await forward(app, invocation);
        aim = await aimed(app, place);
      }
      if (!aim && !place) throw new Error(`${app.name} has no window to scroll in.`);
      where = aim?.where ?? where;
      return turn();
    };

    const start = now();
    const first = app ? await within() : await turn();
    const answer = (/** @type {any} */ result) => ({ ...done(result), ...gaveFront(front, app) });
    if (args.to === undefined) return answer(first);
    let last = first;
    for (let acts = 1; last.outcome === "changed"; acts += 1) {
      if (acts >= ALL.acts || now() - start >= ALL.ms) return { ...answer(last), end: false };
      last = await turn();
    }
    // The last one found the end: nothing moved for it, and did for those before.
    return last === first ? answer(first) : { ...answer(first), end: true };
  };
}
