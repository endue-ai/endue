// The tools that show her the screen (ADR 0123, ADR 0898): an app's window as a list of its controls,
// with a picture where the list says too little or she asks for one (ADR 0973), and one part of it close
// up. They only read. A place is told on the newest picture, or on what one would show, 0 to 1000
// across and down it (`pictures.js`). `reading.js` has the words alone.
import { BEHIND_HINT } from "./behind.js";
import { lines, tooLittle } from "./list.js";
import { nameOf, outline } from "./outline.js";
import { aiming, shared, windowRoot } from "./where.js";

/** @typedef {import("./where.js").See} See */
/** @typedef {import("./views.js").View} View */
/** @typedef {import("./views.js").Invocation} Invocation */
/** @typedef {import("./pictures.js").Rect} Rect */
/** @typedef {Record<string, any>} Args */
/**
 * @typedef {{ see: See, tell: (invocation: Invocation) => See,
 *   view: (invocation: Invocation) => View, narrow: () => boolean,
 *   named: (wanted: unknown) => Promise<any>, running: () => Promise<any[]>,
 *   now?: () => number }} Desk `tell` is `see` for what the asker is told, `narrow` whether the
 *   person's app list is in force, `named` a running app by what she calls it, else an error that
 *   says to open it
 */

/** The most pixels of a picture an agent reads, and of a close-up, for each of its points: enough
 *  for small print, and no more of what she may keep of a request (ADR 0898). */
const SHOT = { maxWidth: 1280, maxHeight: 800 };
const CLOSE = 4;
/** How much of an app's window a look reads: its first 300 things, as deep as they lie. */
const TREE = { depth: 20, nodes: 300 };
/** How many close-ups follow each other before she has to act on what she sees. */
const CLOSER = 3;
/** After this long they are counted afresh. */
const AFRESH = 60_000;
/** The most controls a close-up names. */
const NAMED = 40;
/** How many controls the line on what a look showed names, and how long it is, in characters. */
const ABOUT = { names: 8, long: 160 };
/** What she is told where no app tells its controls. */
const SILENT = "No app tells its controls here: go by the picture, and act at a place on it.";
/** What she is told where the list came alone. */
const LISTED = "The list alone. screenshot: true adds a picture.";
/** The least a close-up of a control shows round it, in points. */
const ROUND = { width: 160, height: 100 };

/** A picture's bytes stay at the top of the answer, `image` (base64) beside its `mediaType`: the
 *  shape the core lifts into a picture for the brain, never sent as text (ADR 0466). */
const image = (/** @type {any} */ shot) =>
  typeof shot.image === "string" ? { image: shot.image, mediaType: shot.mediaType } : {};

/**
 * What stays of a look once newer ones took its place, in a line: its picture, the app or what it was
 * a close-up of, its window and some of what could be pressed there. It comes first in the answer.
 * @param {number | undefined} picture
 * @param {string | undefined} of
 * @param {any[]} nodes
 */
function inALine(picture, of, nodes) {
  const window = nodes.find((e) => /window$/i.test(e.role) && nameOf(e));
  const title = window && nameOf(window);
  const names = nodes.filter((e) => e.actions?.length && e !== window).map(nameOf);
  const some = [...new Set(names.filter((name) => name && name !== title))].slice(0, ABOUT.names);
  const where = [of, title && `"${title}"`].filter(Boolean).join(" ");
  const what = [picture && `picture ${picture}`, where].filter(Boolean).join(", ");
  return [...[what, some.join(", ")].filter(Boolean).join(": ")].slice(0, ABOUT.long).join("");
}

/** A part of the screen in whole points, reaching no less. @param {Rect} part @returns {Rect} */
function whole(part) {
  const [x, y] = [Math.floor(part.x), Math.floor(part.y)];
  const [right, down] = [Math.ceil(part.x + part.width), Math.ceil(part.y + part.height)];
  return { x, y, width: right - x, height: down - y };
}

/** A control's frame with some of what is round it. @param {Rect} frame @returns {Rect} */
function around(frame) {
  const width = Math.max(ROUND.width, frame.width * 1.4);
  const height = Math.max(ROUND.height, frame.height * 1.4);
  const [x, y] = [frame.x - (width - frame.width) / 2, frame.y - (height - frame.height) / 2];
  return { x, y, width, height };
}

/** @param {Desk} desk */
export function lookingTools(desk) {
  const { see, tell, view, now = Date.now } = desk;
  const aimed = aiming(desk);

  return {
    /**
     * @param {Args} args
     * @param {Invocation} invocation
     * @param {any} [read] the window's things, where they were read just now
     */
    async look(args, invocation, read) {
      const { pictures, seen } = view(invocation);
      const { app, front, where } = await aimed(args);
      const told = tell(invocation);
      const things = async () => {
        // The app in front is read from the window that has the keys.
        const root = app && !app.active ? { root: await windowRoot(see, app.pid) } : {};
        const depth = args.depth === undefined ? {} : { depth: args.depth };
        return told("computer.ax.tree", { ...root, ...TREE, ...depth });
      };
      const tree = await (read ??
        things().catch((/** @type {any} */ error) => {
          // Where no app tells its controls there is still the picture to go by.
          if (error?.code !== "unsupported" || args.screenshot === false) throw error;
          return { pid: front?.pid, app: front, nodes: [], truncated: false, silent: true };
        }));
      seen.keep(tree.pid, tree.nodes, true);
      const target = where.target ? { target: where.target } : {};
      const area = where.bounds && shared(where.bounds, where.front);
      // A display she names is one she wants to see: the list is only of one app on it.
      const pictured =
        args.screenshot ?? (args.display !== undefined || tooLittle(tree.nodes, area));
      const numbered = seen.number(tree.pid, tree.nodes, pictured ? area : undefined);
      const marks = numbered.marks.length ? { marks: numbered.marks } : {};
      const shot = pictured
        ? await told("computer.screenshot", { ...target, ...SHOT, ...marks })
        : undefined;
      const bounds = shot?.bounds ?? where.bounds;
      const picture = bounds ? { picture: pictures.add({ bounds, ...target }) } : {};
      const { displays, window, display } = where;
      return {
        about: inALine(picture.picture, tree.app?.name, tree.nodes),
        app: tree.app
          ? { name: tree.app.name, bundleId: tree.app.bundleId, pid: tree.pid }
          : undefined,
        elements: lines(tree.nodes, await pictures.places(), numbered.by),
        truncated: tree.truncated,
        ...(tree.silent ? { note: SILENT } : pictured ? {} : { note: LISTED }),
        ...(app && !app.active ? { behind: true, hint: BEHIND_HINT } : {}),
        screen: {
          ...picture,
          ...(shot ? { width: shot.width, height: shot.height } : {}),
          ...(window === undefined ? { display } : { window }),
          ...(displays.length > 1 ? { displays: displays.map((d) => d.id) } : {}),
          ...(shot?.hidden ? { hidden: shot.hidden } : {}),
        },
        ...(shot ? image(shot) : {}),
      };
    },

    async zoom(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const mine = view(invocation);
      const { pictures, seen } = mine;
      const lately = mine.closer.filter((at) => now() - at < AFRESH);
      if (lately.length >= CLOSER)
        throw new Error(
          `That was ${CLOSER} close-ups in a row. Act on what you see, or read the words with endue.computer.read.`,
        );
      const from = Number(args.picture ?? pictures.newest());
      const { bounds, ...again } = await pictures.pictured(from || undefined);
      const control = args.n !== undefined || args.element !== undefined;
      const part = control
        ? around(seen.place(seen.ref(args)).frame)
        : await pictures.part(args, from || undefined);
      const crop = shared(part, bounds);
      const fine = {
        maxWidth: Math.min(SHOT.maxWidth, Math.ceil(crop.width * CLOSE)),
        maxHeight: Math.min(SHOT.maxHeight, Math.ceil(crop.height * CLOSE)),
      };
      const shot = await tell(invocation)("computer.screenshot", { ...again, crop, ...fine });
      mine.closer = [...lately, now()];
      const picture = pictures.add({ bounds: shot.bounds, ...again });
      const { pid, elements } = seen.inside(shot.bounds);
      const near = elements.filter((e) => nameOf(e)).slice(0, NAMED);
      return {
        about: inALine(picture, `a close-up of picture ${from}`, near),
        elements: outline(near, pid, await pictures.places()),
        // In screen points, as a screenshot or a recording of this part takes it (ADR 0900).
        screen: { picture, width: shot.width, height: shot.height, area: whole(shot.bounds) },
        note: `x and y are on this close-up now. A place on the picture before needs picture: ${from}.`,
        ...image(shot),
      };
    },
  };
}
