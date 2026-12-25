// The tools that look for one thing (ADR 0635, ADR 0898): a control by its role and name, a ring
// round it for the person to see, and waiting until it, a window or an app is there. They only read.
import { shownIn } from "./focus.js";
import { nameOf, outline } from "./outline.js";

/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./views.js").Invocation} Invocation */

/** How far a find goes when the first levels hold nothing: a web page's controls lie deep. */
const DEEP = { depth: 40, nodes: 3000 };
/** How long a wait lasts, in seconds, and how often it looks, in milliseconds. */
const WAIT = { most: 30, usual: 10, every: 300 };
/** The most elements a wait tells of. */
const WAITED = 5;

const LOOK =
  "Not in the app's interface. See the screen with endue.computer.look, or read its words with endue.computer.read.";
const SHOW =
  "Not in the app's interface. Look at the screen with endue.computer.look, then call again with the frame you see there: x, y, width and height, each from 0 to 1000 on the picture.";

const holds = (/** @type {unknown} */ text, /** @type {unknown} */ part) =>
  typeof text === "string" && text.toLowerCase().includes(String(part).toLowerCase());

/** @param {Desk & { pause?: (ms: number) => Promise<unknown> }} desk */
export function findingTools({ see, tell, view, named, now = Date.now, pause = sleep }) {
  /**
   * The elements by role and title in the app named or in front, looked for deeper when need be.
   * @param {Args} args
   * @param {number} limit
   * @param {import("./where.js").See} [read]
   */
  const search = async (args, limit, read = see) => {
    const query = {
      ...(args.app === undefined ? {} : { root: { pid: (await named(args.app)).pid, path: [] } }),
      ...(args.role ? { role: args.role } : {}),
      ...(args.title ? { title: args.title } : {}),
      limit,
    };
    const near = await read("computer.ax.find", query);
    return near.elements.length ? near : read("computer.ax.find", { ...query, ...DEEP });
  };

  /** What is there now of what a wait is for: the window, the control, or the app with a window. */
  const there = async (/** @type {Args} */ args) => {
    if (args.title || args.role) {
      const { elements } = await search(args, WAITED);
      return elements.length ? { elements } : undefined;
    }
    const app = args.app === undefined ? undefined : await named(args.app);
    const { windows } = await see("computer.windows");
    return windows
      .filter((/** @type {any} */ w) => w.layer === 0 && w.onScreen !== false)
      .filter((/** @type {any} */ w) => !app || w.pid === app.pid)
      .find((/** @type {any} */ w) => !args.window || holds(w.title, args.window));
  };

  return {
    async find(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const { pictures, seen } = view(invocation);
      const { pid, elements } = await search(args, args.limit ?? 20, tell(invocation));
      seen.keep(pid, elements);
      const answer = {
        elements: outline(elements, pid, await pictures.places()),
        ...(elements.length ? {} : { hint: LOOK }),
      };
      const frames = elements.flatMap((/** @type {any} */ e) => (e.frame ? [e.frame] : []));
      const gist = elements.length === 1 ? nameOf(elements[0]) : undefined;
      return shownIn(see, answer, { frames, kind: "read", pid, gist });
    },

    async wait(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const { pictures, seen } = view(invocation);
      if (!args.title && !args.role && !args.window && args.app === undefined)
        throw new Error("Say what to wait for: a title or role, a window's title, or an app.");
      const seconds = Math.min(WAIT.most, Math.max(1, Number(args.seconds ?? WAIT.usual)));
      const [start, gone] = [now(), args.gone === true];
      for (;;) {
        // An app that is not running yet has nothing there; that is what the wait is for.
        const found = await there(args).catch((error) => {
          if (/is not running/.test(String(error))) return undefined;
          throw error;
        });
        const waited = Math.round((now() - start) / 100) / 10;
        if (!found === gone) {
          if (!found) return { gone: true, waited };
          if (!found.elements)
            return {
              found: true,
              waited,
              window: { window: found.id, app: found.app, title: found.title },
            };
          // Told of now: what it is by this moment is what her next act is held to.
          const { pid, elements } = await search(args, WAITED, tell(invocation));
          seen.keep(pid, elements);
          return { found: true, waited, elements: outline(elements, pid, await pictures.places()) };
        }
        if (waited >= seconds)
          return {
            [gone ? "gone" : "found"]: false,
            waited,
            hint: gone ? "It is still there." : LOOK,
          };
        await pause(WAIT.every);
      }
    },

    async point(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      // A ring over any app (ADR 0635): what the brain saw on the screen, else the control the
      // accessibility tree names. It only shows, so it is a read. With stay it is a teaching mark
      // that stays until it is cleared, numbered by its step (ADR 0787).
      const { pictures, seen } = view(invocation);
      const stay = args.stay === true;
      const ring = async (/** @type {any} */ frame) => {
        const { seconds } = await see("computer.point", {
          frame,
          ...(args.caption ? { caption: String(args.caption) } : {}),
          ...(stay ? { stay } : {}),
          ...(args.step === undefined ? {} : { step: Number(args.step) }),
          ...(args.seconds === undefined || stay ? {} : { seconds: Number(args.seconds) }),
        });
        return stay ? { stays: true } : { seconds };
      };
      if (args.frame) {
        const frame = await pictures.part(args.frame, args.picture);
        const answer = { found: true, ...(await ring(frame)) };
        const gist = args.caption ? String(args.caption) : undefined;
        return shownIn(see, answer, { frames: [frame], kind: "read", gist });
      }
      if (args.n !== undefined) {
        const { frame, seen: control } = seen.place(seen.ref(args));
        const answer = { found: true, label: control.title, ...(await ring(frame)) };
        return shownIn(see, answer, { frames: [frame], kind: "read", gist: control.title });
      }
      if (!args.title && !args.role) {
        throw new Error(
          "Say what to show: its title (and role), its number n, or the frame you saw.",
        );
      }
      const { pid, elements } = await search(args, 1);
      const element = elements.find((/** @type {any} */ e) => e.frame);
      if (!element) return { found: false, hint: SHOW };
      const lasts = await ring(element.frame);
      const [told] = outline([element], pid, await pictures.places());
      const shown = { frames: [element.frame], pid, gist: nameOf(element) };
      return shownIn(see, { found: true, ...told, ...lasts }, { ...shown, kind: "read" });
    },

    async "clear-marks"() {
      await see("computer.point.clear", {});
      return { cleared: true };
    },
  };
}

const sleep = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));
